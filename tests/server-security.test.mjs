import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,readFile,writeFile,mkdir,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server/app.mjs';

const START=Date.parse('2030-01-15T12:00:00Z');

async function laboratory(t,options={}){
 let clock=START;
 const app=createApp({origin:'http://127.0.0.1:0',now:()=>clock,...options});
 await app.listen({host:'127.0.0.1',port:0});
 t.after(()=>app.close());
 return {app,setTime:value=>{clock=value;}};
}

function client(app){
 const state={cookie:'',csrf:''};
 return {state,async request(path,{method='GET',body,headers={},cookie,csrf,raw=false}={}){
  const h={...(state.cookie?{Cookie:cookie??state.cookie}:{}),...headers};
  if(cookie!==undefined)h.Cookie=cookie;
  if(method!=='GET')Object.assign(h,{Origin:app.origin,'X-CSRF-Token':csrf??state.csrf,'Content-Type':'application/json',...headers});
  const result=await fetch(app.origin+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});
  const setCookie=result.headers.getSetCookie();if(setCookie.length)state.cookie=setCookie.at(-1).split(';')[0];
  const bytes=new Uint8Array(await result.arrayBuffer());
  const data=raw?null:JSON.parse(new TextDecoder().decode(bytes));
  if(data?.csrf_token)state.csrf=data.csrf_token;
  return {status:result.status,data,bytes,headers:result.headers};
 }};
}

async function signIn(c,email='review-a@example.test'){
 const boot=await c.request('/api/session');assert.equal(boot.status,200);
 const challenge=await c.request('/api/auth/request',{method:'POST',body:{email,consent:true}});assert.equal(challenge.status,202);
 const inbox=await c.request('/api/lab/code');assert.equal(inbox.status,200);
 const result=await c.request('/api/auth/verify',{method:'POST',body:{challenge_id:challenge.data.challenge_id,code:inbox.data.code}});assert.equal(result.status,200);
 return {user:result.data.user,challenge,inbox};
}

const upload=(c,text='SYNTHETIC review fixture\n')=>c.request('/api/files',{method:'POST',body:{name:'example.txt',content_base64:Buffer.from(text).toString('base64'),synthetic:true}});

test('security: another synthetic user cannot read, delete or enumerate an owned file',async t=>{
 const {app}=await laboratory(t),a=client(app),b=client(app);
 await signIn(a);await signIn(b,'review-b@example.test');
 const saved=await upload(a);assert.equal(saved.status,201);const id=saved.data.file.id;
 const foreign=await b.request('/api/files/'+id+'/download');assert.equal(foreign.status,404);
 const missing=await b.request('/api/files/00000000-0000-4000-8000-000000000000/download');assert.deepEqual(foreign.data,missing.data);
 assert.equal((await b.request('/api/files/'+id,{method:'DELETE',body:{}})).status,404);
 assert.equal((await b.request('/api/files')).data.files.length,0);
 const bytes=await a.request('/api/files/'+id+'/download',{raw:true});assert.equal(bytes.status,200);
 assert.equal(new TextDecoder().decode(bytes.bytes),'SYNTHETIC review fixture\n');
 assert.equal(bytes.headers.get('x-content-sha256'),createHash('sha256').update(bytes.bytes).digest('hex'));
 assert.match(bytes.headers.get('content-disposition'),/^attachment; filename="demo-file-\d+\.txt"$/);
 assert.equal(bytes.headers.get('x-content-type-options'),'nosniff');
});

test('security: the local code belongs to its requesting guest and is not replayable',async t=>{
 const {app}=await laboratory(t),a=client(app),b=client(app);
 await a.request('/api/session');await b.request('/api/session');
 const guestCookie=a.state.cookie,guestCsrf=a.state.csrf;
 const pending=await a.request('/api/auth/request',{method:'POST',body:{email:'review-code@example.test',consent:true}});
 const code=await a.request('/api/lab/code');
 assert.equal((await b.request('/api/lab/code')).status,404);
 const payload={challenge_id:pending.data.challenge_id,code:code.data.code};
 assert.equal((await b.request('/api/auth/verify',{method:'POST',body:payload})).status,400);
 assert.equal((await a.request('/api/auth/verify',{method:'POST',body:payload})).status,200);
 assert.notEqual(a.state.cookie,guestCookie);assert.notEqual(a.state.csrf,guestCsrf);
 assert.equal((await a.request('/api/files',{cookie:guestCookie})).status,401);
 assert.equal((await b.request('/api/auth/verify',{method:'POST',body:payload})).status,400);
});

test('security: Origin, fetch-site and CSRF gates apply before and after authentication',async t=>{
 const {app}=await laboratory(t),a=client(app);
 assert.equal((await a.request('/api/session',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 assert.equal((await a.request('/api/session',{headers:{Origin:'https://outside.example.test'}})).status,403);
 await a.request('/api/session');
 const body={email:'review-origin@example.test',consent:true};
 assert.equal((await a.request('/api/auth/request',{method:'POST',body,csrf:'wrong'})).status,403);
 assert.equal((await a.request('/api/auth/request',{method:'POST',body,headers:{Origin:'https://outside.example.test'}})).status,403);
 await signIn(a,'review-origin@example.test');
 assert.equal((await a.request('/api/profile',{method:'PATCH',body:{compact:true},csrf:'wrong'})).status,403);
 assert.equal((await a.request('/api/profile',{method:'PATCH',body:{compact:true},headers:{Origin:'null'}})).status,403);
 assert.equal((await a.request('/api/profile',{method:'PATCH',body:{compact:true,role:'admin'}})).status,400);
 assert.equal((await a.request('/api/session')).data.user.role,'member');
});

test('security: logout revokes a body-in-flight mutation from the prior session',async t=>{
 const {app}=await laboratory(t),a=client(app);await signIn(a,'review-inflight@example.test');
 const body=JSON.stringify({compact:true});
 const pending=new Promise((resolve,reject)=>{
  const req=http.request(app.origin+'/api/profile',{method:'PATCH',headers:{Host:new URL(app.origin).host,Origin:app.origin,Cookie:a.state.cookie,'X-CSRF-Token':a.state.csrf,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{
   const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(chunks).toString())}));
  });
  req.on('error',reject);req.write(body.slice(0,1));
  setTimeout(async()=>{
   try{const loggedOut=await a.request('/api/auth/logout',{method:'POST',body:{}});assert.equal(loggedOut.status,200);req.end(body.slice(1));}catch(error){req.destroy();reject(error);}
  },40);
 });
 const late=await pending;
 assert.equal(late.status,401,'revoked session must be rechecked after the asynchronous request body');
 await signIn(a,'review-inflight@example.test');
 assert.equal((await a.request('/api/session')).data.user.compact,false);
});

test('security: account deletion revokes other sessions and cascades stored files',async t=>{
 const {app}=await laboratory(t),a=client(app),b=client(app);
 await signIn(a,'review-delete@example.test');const first=await upload(a);const oldUser=(await a.request('/api/session')).data.user.id;
 await signIn(b,'review-delete@example.test');
 assert.equal((await a.request('/api/account',{method:'DELETE',body:{confirmation:'DELETE'}})).status,200);
 assert.equal((await b.request('/api/files')).status,401);
 await signIn(a,'review-delete@example.test');
 assert.notEqual((await a.request('/api/session')).data.user.id,oldUser);
 assert.equal((await a.request('/api/files')).data.files.length,0);
 assert.equal((await a.request('/api/files/'+first.data.file.id+'/download')).status,404);
});

test('security: file state persists in a dedicated database while raw login codes are not stored',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'athenos-security-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const dbPath=join(folder,'laboratory.sqlite');
 const first=await laboratory(t,{dbPath}),a=client(first.app);
 const identity=await signIn(a,'review-persist@example.test');const saved=await upload(a);
 const cookie=a.state.cookie;await first.app.close();
 const disk=await readFile(dbPath);assert.equal(disk.includes(Buffer.from(identity.inbox.data.code)),false);assert.equal(disk.includes(Buffer.from(cookie.split('=')[1])),false);
 const second=await laboratory(t,{dbPath}),b=client(second.app);b.state.cookie=cookie;
 const session=await b.request('/api/session');assert.equal(session.data.authenticated,true);
 assert.equal(session.data.user.id,identity.user.id);
 const downloaded=await b.request('/api/files/'+saved.data.file.id+'/download',{raw:true});assert.equal(downloaded.status,200);
 assert.equal(new TextDecoder().decode(downloaded.bytes),'SYNTHETIC review fixture\n');
});

test('security: expired session loses file access and production mode is refused',async t=>{
 assert.throws(()=>createApp({mode:'production'}),/Only lab mode/);
 assert.throws(()=>createApp({origin:'https://public.example.test'}),/loopback/);
 const {app,setTime}=await laboratory(t),a=client(app);await signIn(a,'review-expire@example.test');
 await upload(a);setTime(START+30*60*1000+1);
 assert.equal((await a.request('/api/files')).status,401);
});

test('security: Host spoofing, private runtime paths and static symlinks do not disclose bytes',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'athenos-static-review-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const distDir=join(folder,'dist');await mkdir(distDir);await writeFile(join(distDir,'index.html'),'<!doctype html><title>Synthetic fixture</title>');
 await writeFile(join(folder,'private.txt'),'SYNTHETIC PRIVATE FIXTURE');await symlink(join(folder,'private.txt'),join(distDir,'app.mjs'));
 const {app}=await laboratory(t,{distDir});
 const raw=async(path,headers={})=>new Promise((resolve,reject)=>{
  const target=new URL(app.origin);const req=http.request({hostname:target.hostname,port:target.port,path,method:'GET',headers:{Host:target.host,...headers}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,text:Buffer.concat(chunks).toString()}));});req.on('error',reject);req.end();
 });
 assert.equal((await raw('/api/health',{Host:'outside.example.test'})).status,421);
 assert.equal((await raw('/api/health',{'X-Forwarded-Host':'outside.example.test','X-Forwarded-Proto':'https'})).status,200);
 for(const path of ['/app.mjs','/.athenos-data/laboratory.sqlite','/../private.txt','/%2e%2e/private.txt','/.git/HEAD','/portal/../private.txt']){
  const result=await raw(path);assert.equal(result.status,404,path);assert.equal(result.text.includes('SYNTHETIC PRIVATE FIXTURE'),false);
 }
});

test('security: corrupted stored bytes fail download integrity instead of being served',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'athenos-integrity-review-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const dbPath=join(folder,'laboratory.sqlite');const {app}=await laboratory(t,{dbPath}),a=client(app);await signIn(a,'review-integrity@example.test');
 const saved=await upload(a);const maintenance=new DatabaseSync(dbPath);
 maintenance.prepare('UPDATE files SET body=? WHERE id=?').run(Buffer.from('SYNTHETIC CORRUPTION'),saved.data.file.id);maintenance.close();
 const result=await a.request('/api/files/'+saved.data.file.id+'/download');assert.equal(result.status,500);assert.equal(result.data.error.code,'integrity');assert.equal(JSON.stringify(result.data).includes('SYNTHETIC CORRUPTION'),false);
});

test('security: code expiry is checked after an in-flight verification body completes',async t=>{
 const {app,setTime}=await laboratory(t),a=client(app);await a.request('/api/session');
 const pending=await a.request('/api/auth/request',{method:'POST',body:{email:'review-body-expiry@example.test',consent:true}});
 const inbox=await a.request('/api/lab/code');const body=JSON.stringify({challenge_id:pending.data.challenge_id,code:inbox.data.code});
 const result=await new Promise((resolve,reject)=>{
  const req=http.request(app.origin+'/api/auth/verify',{method:'POST',headers:{Host:new URL(app.origin).host,Origin:app.origin,Cookie:a.state.cookie,'X-CSRF-Token':a.state.csrf,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(chunks).toString())}));});
  req.on('error',reject);req.write(body.slice(0,1));setTimeout(()=>{setTime(START+10*60*1000+1);req.end(body.slice(1));},40);
 });
 assert.equal(result.status,400);assert.equal((await a.request('/api/session')).data.authenticated,false);
});
