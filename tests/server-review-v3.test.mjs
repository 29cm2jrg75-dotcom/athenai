import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server/app.mjs';
import {FILE_LIMITS} from '../dist/files.mjs';

const START=Date.parse('2030-01-15T12:00:00Z');
async function laboratory(t,options={}){
 const app=createApp({origin:'http://127.0.0.1:0',now:()=>START,...options});
 await app.listen({port:0});t.after(()=>app.close());return app;
}
function client(app){
 const state={cookie:'',csrf:''};
 const request=async(path,{method='GET',body,headers={},updateCookie=true}={})=>{
  const response=await fetch(app.origin+path,{method,headers:{...(state.cookie?{Cookie:state.cookie}:{}),...(method==='GET'?{}:{Origin:app.origin,'X-CSRF-Token':state.csrf,'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
  const cookie=response.headers.get('set-cookie');if(cookie&&updateCookie)state.cookie=cookie.split(';')[0];
  const data=await response.json();if(data.csrf_token)state.csrf=data.csrf_token;
  return {status:response.status,headers:response.headers,data};
 };
 const challenge=async(email='review-v3@example.test')=>{
  await request('/api/session');
  const pending=await request('/api/auth/request',{method:'POST',body:{email,consent:true}});assert.equal(pending.status,202);
  const inbox=await request('/api/lab/code');assert.equal(inbox.status,200);
  return {challenge_id:pending.data.challenge_id,code:inbox.data.code};
 };
 return {state,request,challenge,async login(email){const body=await challenge(email);const result=await request('/api/auth/verify',{method:'POST',body});assert.equal(result.status,200);return result;},upload(text,name='sample.txt'){return request('/api/files',{method:'POST',body:{name,content_base64:Buffer.from(text).toString('base64'),synthetic:true}});}};
}

// Leave the request body unfinished until a response arrives or a local 500 ms fallback ends it.
// This distinguishes prompt rejection at the trust boundary from rejection only after EOF.
async function unfinishedBody(app,c,{headers={},payload=' ',path='/api/auth/request'}={}){
 return new Promise((resolve,reject)=>{
  let responseReceived=false,timer;
  const request=http.request(app.origin+path,{method:'POST',headers:{Host:new URL(app.origin).host,Origin:app.origin,Cookie:c.state.cookie,'X-CSRF-Token':c.state.csrf,'Content-Type':'application/json',Connection:'keep-alive',...headers}},response=>{
   responseReceived=true;const beforeEnd=!request.writableEnded;clearTimeout(timer);const chunks=[];
   response.on('data',chunk=>chunks.push(chunk));response.on('error',reject);
   response.on('end',()=>{request.destroy();resolve({status:response.statusCode,headers:response.headers,beforeEnd,data:JSON.parse(Buffer.concat(chunks).toString())});});
  });
  request.on('error',error=>{if(!responseReceived){clearTimeout(timer);reject(error);}});
  request.write(payload,()=>{if(!responseReceived)timer=setTimeout(()=>request.end(),500);});
 });
}

test('security v3: challenge identifiers require strings without coercing arrays into database parameters',async t=>{
 const app=await laboratory(t),c=client(app),pending=await c.challenge();
 for(const challenge_id of [[pending.challenge_id],{id:pending.challenge_id},null,1,true]){
  const result=await c.request('/api/auth/verify',{method:'POST',body:{challenge_id,code:pending.code}});
  assert.equal(result.status,400);assert.equal(result.data.error.code,'schema');
 }
 assert.equal((await c.request('/api/session')).data.authenticated,false);
 assert.equal((await c.request('/api/auth/verify',{method:'POST',body:pending})).status,200);
});

test('security v3: oversized chunked bodies are rejected and closed before the client finishes sending',async t=>{
 const app=await laboratory(t),c=client(app);await c.request('/api/session');
 const result=await unfinishedBody(app,c,{payload:' '.repeat(Math.ceil(FILE_LIMITS.fileBytes/3)*4+2049)});
 assert.equal(result.status,413);assert.equal(result.data.error.code,'body_size');
 assert.equal(result.beforeEnd,true,'do not wait for EOF after crossing the request limit');
 assert.equal(result.headers.connection,'close');
 assert.equal((await c.request('/api/session')).data.pending,null);
});

test('security v3: an early Origin rejection closes an unfinished request without changing identity',async t=>{
 const app=await laboratory(t),c=client(app);await c.request('/api/session');const cookie=c.state.cookie;
 const result=await unfinishedBody(app,c,{headers:{Origin:'https://outside.example.test'}});
 assert.equal(result.status,403);assert.equal(result.data.error.code,'origin');assert.equal(result.beforeEnd,true);
 assert.equal(result.headers.connection,'close');assert.equal(result.headers['set-cookie'],undefined);
 const session=await c.request('/api/session');assert.equal(c.state.cookie,cookie);assert.equal(session.data.pending,null);
});

test('security v3: a rolled back sign-in never sends a replacement session cookie',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'athenos-v3-rollback-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const dbPath=join(folder,'laboratory.sqlite'),app=await laboratory(t,{dbPath}),c=client(app),pending=await c.challenge('rollback@example.test');
 const maintenance=new DatabaseSync(dbPath);t.after(()=>maintenance.close());
 maintenance.exec("CREATE TRIGGER fail_sign_in BEFORE INSERT ON events WHEN NEW.action='signed_in' BEGIN SELECT RAISE(ABORT,'synthetic write fault'); END;");
 const cookie=c.state.cookie,result=await c.request('/api/auth/verify',{method:'POST',body:pending,updateCookie:false});
 assert.equal(result.status,500);assert.deepEqual(result.data,{error:{code:'unavailable',message:'The local service is unavailable.'}});
 assert.equal(maintenance.prepare('SELECT count(*) AS n FROM users').get().n,0,'the account transaction rolled back');
 assert.equal((await c.request('/api/session')).data.authenticated,false);assert.equal(c.state.cookie,cookie);
 assert.equal(result.headers.has('set-cookie'),false,'a failed transaction must not replace the usable guest cookie');
 maintenance.exec('DROP TRIGGER fail_sign_in');
 assert.equal((await c.request('/api/auth/verify',{method:'POST',body:pending})).status,200);
});

test('security v3: prototype-shaped keys remain rejected data and do not change another request',async t=>{
 const app=await laboratory(t),c=client(app);await c.login();
 for(const body of ['{"compact":true,"__proto__":{"admin":true}}','{"compact":true,"constructor":{"prototype":{"admin":true}}}']){
  assert.equal((await c.request('/api/profile',{method:'PATCH',body})).data.error.code,'schema');
 }
 for(const content of ['{"synthetic":true,"nested":{"__proto__":{"admin":true}}}','{"synthetic":true,"nested":{"constructor":{"prototype":{"admin":true}}}}']){
  assert.equal((await c.upload(content,'sample.json')).data.error.code,'file_json');
 }
 assert.equal({}.admin,undefined);
 const ordinary=await c.upload('{"synthetic":true,"note":"__proto__ is plain text"}','sample.json');assert.equal(ordinary.status,201);
 const session=await c.request('/api/session');assert.equal(session.data.user.role,'member');assert.equal(session.data.user.compact,false);
});

test('security v3: concurrent duplicate and final-slot uploads respect owner quotas',async t=>{
 const app=await laboratory(t),c=client(app);await c.login();
 const duplicates=await Promise.all([c.upload('SYNTHETIC same bytes'),c.upload('SYNTHETIC same bytes')]);
 assert.deepEqual(duplicates.map(x=>x.status).sort(),[200,201]);assert.equal(duplicates[0].data.file.id,duplicates[1].data.file.id);
 for(let i=0;i<FILE_LIMITS.count-2;i++)assert.equal((await c.upload('SYNTHETIC unique '+i)).status,201);
 const last=await Promise.all([c.upload('SYNTHETIC final A'),c.upload('SYNTHETIC final B')]);
 assert.deepEqual(last.map(x=>x.status).sort(),[201,409]);assert.equal(last.find(x=>x.status===409).data.error.code,'file_count');
 const files=await c.request('/api/files');assert.equal(files.data.files.length,FILE_LIMITS.count);
});

test('security v3: new frontend assets use explicit static names while arbitrary PNG and modules stay private',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'athenos-v3-static-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const distDir=join(folder,'dist');await mkdir(distDir);
 for(const name of ['mission.mjs','mission-ui.mjs','athenos-mark.png','private.mjs','private.png'])await writeFile(join(distDir,name),'SYNTHETIC static fixture');
 const app=await laboratory(t,{distDir});
 for(const [name,type] of [['mission.mjs','text/javascript'],['mission-ui.mjs','text/javascript'],['athenos-mark.png','image/png']]){
  const response=await fetch(app.origin+'/'+name);assert.equal(response.status,200);assert.ok(response.headers.get('content-type').startsWith(type));
  assert.match(response.headers.get('content-security-policy'),/connect-src 'none'/u);await response.arrayBuffer();
 }
 for(const name of ['private.mjs','private.png']){const response=await fetch(app.origin+'/'+name);assert.equal(response.status,404);await response.arrayBuffer();}
});
