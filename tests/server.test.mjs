import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir,symlink,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request as httpRequest} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createApp,normalizeLabEmail,validateOrigin} from '../server/app.mjs';
import {readServerConfig} from '../server/start.mjs';
import {FILE_LIMITS} from '../dist/files.mjs';

const INITIAL=Date.parse('2030-01-15T12:00:00Z');
async function laboratory(t,options={}){
 let clock=INITIAL;
 const app=createApp({origin:'http://127.0.0.1:0',now:()=>clock,...options});
 await app.listen({port:0});t.after(()=>app.close());
 return {app,advance:ms=>{clock+=ms;},set:value=>{clock=value;}};
}
function client(app){
 const jar={cookie:'',csrf:''};
 jar.call=async(path,{method='GET',body,headers={},raw=false}={})=>{
  const h={...(jar.cookie?{Cookie:jar.cookie}:{}),...(!['GET','HEAD'].includes(method)?{Origin:app.origin,'X-CSRF-Token':jar.csrf,'Content-Type':'application/json'}:{}),...headers};
  for(const key of Object.keys(h))if(h[key]===null)delete h[key];
  const response=await fetch(app.origin+path,{method,headers:h,...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
  const cookie=response.headers.get('set-cookie');if(cookie)jar.cookie=cookie.split(';')[0];
  const bytes=new Uint8Array(await response.arrayBuffer());let data=null;
  if(!raw&&bytes.length){try{data=JSON.parse(new TextDecoder().decode(bytes));}catch{data=new TextDecoder().decode(bytes);}}
  if(data?.csrf_token)jar.csrf=data.csrf_token;
  return {status:response.status,headers:response.headers,data,bytes};
 };
 jar.bootstrap=()=>jar.call('/api/session');
 jar.login=async(email='demo@example.test')=>{
  await jar.bootstrap();const challenge=await jar.call('/api/auth/request',{method:'POST',body:{email,consent:true}});assert.equal(challenge.status,202);
  const mailbox=await jar.call('/api/lab/code');assert.equal(mailbox.status,200);
  const verified=await jar.call('/api/auth/verify',{method:'POST',body:{challenge_id:challenge.data.challenge_id,code:mailbox.data.code}});assert.equal(verified.status,200);
  return {challenge:challenge.data,mailbox:mailbox.data,session:verified.data};
 };
 jar.upload=async(text='SYNTHETIC sample\n',name='example.txt')=>jar.call('/api/files',{method:'POST',body:{name,content_base64:Buffer.from(text).toString('base64'),synthetic:true}});
 return jar;
}
async function rawRequest(app,path,headers={}){
 const target=new URL(app.origin);
 return new Promise((resolve,reject)=>{
  const req=httpRequest({hostname:target.hostname,port:target.port,path,headers:{Host:target.host,...headers}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));});req.on('error',reject);req.end();
 });
}

test('server configuration is lab-only, loopback-only, and ignores proxy identity',()=>{
 assert.throws(()=>createApp({mode:'production'}),/Production/u);
 for(const origin of ['https://public.example.test','http://127.0.0.1.attacker.test:8000','http://user:pass@127.0.0.1:8000','http://127.0.0.1:8000/path'])assert.throws(()=>validateOrigin(origin));
 assert.throws(()=>readServerConfig({ATHENOS_MODE:'production'},[]));
 assert.throws(()=>readServerConfig({NODE_ENV:'production'},[]));
 assert.throws(()=>readServerConfig({HOST:'0.0.0.0'},[]));
 const ordinary=readServerConfig({},[]);assert.equal(ordinary.host,'127.0.0.1');assert.equal(ordinary.port,8000);
 const managed=readServerConfig({SITES_MANAGED_LINUX_CONTAINER:'1'},['--port','4173','--host','0.0.0.0']);assert.equal(managed.origin,'http://127.0.0.1:4173');
 const strict=readServerConfig({SITES_MANAGED_LINUX_CONTAINER:'1'},['--host','127.0.0.1','--port','4173','--strictPort']);assert.equal(strict.origin,'http://127.0.0.1:4173');assert.equal(strict.host,'127.0.0.1');
 assert.equal(normalizeLabEmail(' DEMO@example.test '),'demo@example.test');assert.equal(normalizeLabEmail('person@example.org'),null);
});

test('guest bootstrap supplies a separate CSRF token and HttpOnly SameSite cookie',async t=>{
 const {app}=await laboratory(t),a=client(app),result=await a.bootstrap();
 assert.equal(result.status,200);assert.equal(result.data.authenticated,false);assert.equal(result.data.user,null);assert.match(result.data.csrf_token,/^[\w-]{43}$/u);
 assert.match(result.headers.get('set-cookie'),/HttpOnly/u);assert.match(result.headers.get('set-cookie'),/SameSite=Strict/u);assert.doesNotMatch(result.headers.get('set-cookie'),/Secure/u);
 assert.notEqual(a.csrf,a.cookie.split('=')[1]);assert.equal(result.data.capabilities.production,false);assert.equal(result.data.capabilities.email_delivery,false);
});

test('read endpoints reject foreign Origin and cross-site bootstrap without setting cookies',async t=>{
 const {app}=await laboratory(t),a=client(app);
 for(const headers of [{Origin:'https://foreign.example.test'},{'Sec-Fetch-Site':'cross-site'}]){const r=await a.call('/api/session',{headers});assert.equal(r.status,403);assert.equal(r.headers.get('set-cookie'),null);}
 const badHost=await rawRequest(app,'/api/session',{Host:'foreign.example.test'});assert.equal(badHost.status,421);
 const proxy=await a.call('/api/session',{headers:{'X-Forwarded-Host':'foreign.example.test','X-Forwarded-Proto':'https'}});assert.equal(proxy.status,200);assert.equal(proxy.data.authenticated,false);
});

test('mutations require the original session, exact origin, CSRF, and JSON',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.bootstrap();const body={email:'demo@example.test',consent:true};
 for(const headers of [{'X-CSRF-Token':null},{'X-CSRF-Token':'wrong'}])assert.equal((await a.call('/api/auth/request',{method:'POST',body,headers})).status,403);
 for(const headers of [{Origin:null},{Origin:'null'},{Origin:'http://127.0.0.1.attacker.test'}])assert.equal((await a.call('/api/auth/request',{method:'POST',body,headers})).status,403);
 assert.equal((await a.call('/api/auth/request',{method:'POST',body,headers:{'Content-Type':'text/plain'}})).status,415);
 assert.equal((await a.call('/api/auth/request',{method:'POST',body,headers:{Cookie:null}})).status,401);
});

test('registration rejects real-domain email, missing consent, unexpected fields and malformed JSON',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.bootstrap();
 for(const [body,code] of [[{email:'person@example.org',consent:true},'email'],[{email:'demo@example.test',consent:false},'consent'],[{email:'demo@example.test',consent:true,role:'admin'},'schema'],['{bad','schema']]){
  const r=await a.call('/api/auth/request',{method:'POST',body});assert.equal(r.status,400);assert.equal(r.data.error.code,code);
 }
});

test('local challenge is bound to the guest cookie and is never part of request response',async t=>{
 const {app}=await laboratory(t),a=client(app),b=client(app);await a.bootstrap();await b.bootstrap();
 const request=await a.call('/api/auth/request',{method:'POST',body:{email:'demo@example.test',consent:true}});assert.equal(request.status,202);assert.equal(Object.hasOwn(request.data,'code'),false);
 const code=await a.call('/api/lab/code');assert.equal(code.status,200);assert.match(code.data.code,/^[A-Za-z0-9_-]{43}$/u);assert.equal(code.data.delivery,'local_lab_only');
 assert.equal((await b.call('/api/lab/code')).status,404);
 assert.equal((await b.call('/api/auth/verify',{method:'POST',body:{challenge_id:request.data.challenge_id,code:code.data.code}})).data.error.code,'challenge');
 const pending=await a.bootstrap();assert.equal(pending.data.pending.challenge_id,request.data.challenge_id);assert.equal(pending.data.pending.email,'demo@example.test');assert.equal(request.data.email,'demo@example.test');
});

test('successful verification rotates guest session and assigns fixed server role',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.bootstrap();const guestCookie=a.cookie,guestCsrf=a.csrf;
 const login=await a.login();assert.equal(login.session.authenticated,true);assert.equal(login.session.user.role,'member');assert.notEqual(a.cookie,guestCookie);assert.notEqual(a.csrf,guestCsrf);
 const old=client(app);old.cookie=guestCookie;old.csrf=guestCsrf;
 assert.equal((await old.call('/api/auth/verify',{method:'POST',body:{challenge_id:login.challenge.challenge_id,code:login.mailbox.code}})).status,401);
 assert.equal((await old.bootstrap()).data.authenticated,false);
 assert.equal((await a.call('/api/lab/code')).status,404);
});

test('one-time challenge cannot replay after success and expires after ten minutes',async t=>{
 const {app,advance}=await laboratory(t),a=client(app);const login=await a.login();
 assert.equal((await a.call('/api/auth/verify',{method:'POST',body:{challenge_id:login.challenge.challenge_id,code:login.mailbox.code}})).status,409);
 const b=client(app);await b.bootstrap();const requested=await b.call('/api/auth/request',{method:'POST',body:{email:'other@example.test',consent:true}}),code=await b.call('/api/lab/code');advance(600001);
 assert.equal((await b.call('/api/auth/verify',{method:'POST',body:{challenge_id:requested.data.challenge_id,code:code.data.code}})).status,400);
 assert.equal((await b.call('/api/lab/code')).status,404);
});

test('five wrong attempts disable a challenge and resend is throttled',async t=>{
 const {app,advance}=await laboratory(t),a=client(app);await a.bootstrap();const req=await a.call('/api/auth/request',{method:'POST',body:{email:'demo@example.test',consent:true}}),code=await a.call('/api/lab/code');
 const resend=await a.call('/api/auth/request',{method:'POST',body:{email:'demo@example.test',consent:true}});assert.equal(resend.status,429);assert.equal(resend.headers.get('retry-after'),'30');
 for(let i=0;i<5;i++){const r=await a.call('/api/auth/verify',{method:'POST',body:{challenge_id:req.data.challenge_id,code:'wrong'}});assert.equal(r.status,i===4?429:400);}
 assert.equal((await a.call('/api/auth/verify',{method:'POST',body:{challenge_id:req.data.challenge_id,code:code.data.code}})).data.error.code,'code_attempts');
 assert.equal((await a.call('/api/lab/code')).status,404);advance(30001);
 assert.equal((await a.call('/api/auth/request',{method:'POST',body:{email:'demo@example.test',consent:true}})).status,202);
});

test('file save/read/download verifies bytes, neutral naming and owner deduplication',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.login();const content='SYNTHETIC plain text\n',saved=await a.upload(content,'private-work-name.txt');
 assert.equal(saved.status,201);assert.equal(saved.data.file.name,'demo-file-0001.txt');assert.equal(saved.data.duplicate,false);
 const id=saved.data.file.id,metadata=await a.call('/api/files/'+id);assert.deepEqual(metadata.data.file,saved.data.file);
 const read=await a.call('/api/files/'+id+'/download',{raw:true});assert.equal(read.status,200);assert.equal(Buffer.from(read.bytes).toString(),content);assert.equal(read.headers.get('x-content-sha256'),saved.data.file.sha256);assert.match(read.headers.get('content-disposition'),/^attachment;/u);
 const duplicate=await a.upload(content,'different.txt');assert.equal(duplicate.status,200);assert.equal(duplicate.data.duplicate,true);assert.equal(duplicate.data.file.id,id);
 const list=await a.call('/api/files');assert.equal(list.data.files.length,1);assert.equal(list.data.usage.bytes,Buffer.byteLength(content));assert.doesNotMatch(JSON.stringify(list.data),/private-work-name/u);
});

test('different users cannot read, download or delete each other files and cannot observe dedup',async t=>{
 const {app}=await laboratory(t),a=client(app),b=client(app);await a.login('alpha@example.test');await b.login('beta@example.test');
 const saved=await a.upload(),id=saved.data.file.id;
 for(const path of ['/api/files/'+id,'/api/files/'+id+'/download'])assert.equal((await b.call(path)).status,404);
 assert.equal((await b.call('/api/files/'+id,{method:'DELETE',body:{}})).status,404);
 assert.equal((await a.call('/api/files')).data.files.length,1);
 const second=await b.upload();assert.equal(second.status,201);assert.equal(second.data.duplicate,false);assert.notEqual(second.data.file.id,id);
 const guest=client(app);await guest.bootstrap();assert.equal((await guest.call('/api/files')).status,401);assert.equal((await guest.upload()).status,401);
});

test('server file checks reject unsafe types, paths, encoding, marker, secrets and CSV formulas',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.login();
 for(const [text,name,code] of [['data','../escape.txt','file_name'],['<svg/>','graphic.svg','file_type'],['{}','data.json','file_marker'],['{"synthetic":true,"__proto__":{}}','data.json','file_json'],['-----BEGIN ' + 'PRIVATE KEY-----','key.txt','file_secret'],['name,value\na,=1+1','sheet.csv','file_csv'],['x;y\na,=1+1','sheet.csv','file_csv']]){
  const result=await a.upload(text,name);assert.equal(result.status,400);assert.equal(result.data.error.code,code);
 }
 for(const base64 of ['not base64','AA=A','====','Zh=='])assert.equal((await a.call('/api/files',{method:'POST',body:{name:'data.txt',content_base64:base64,synthetic:true}})).status,400);
 const binary=await a.call('/api/files',{method:'POST',body:{name:'bad.txt',content_base64:Buffer.from([255,254]).toString('base64'),synthetic:true}});assert.equal(binary.data.error.code,'file_encoding');
 const declaration=await a.call('/api/files',{method:'POST',body:{name:'test.txt',content_base64:'eA==',synthetic:false}});assert.equal(declaration.data.error.code,'file_declaration');
 assert.equal((await a.call('/api/files')).data.usage.count,0);
});

test('file count quota is applied transactionally and deletions free quota',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.login();let first;
 for(let i=0;i<FILE_LIMITS.count;i++){const saved=await a.upload('Synthetic record '+i);assert.equal(saved.status,201);first??=saved.data.file.id;}
 assert.equal((await a.upload('Synthetic extra')).data.error.code,'file_count');
 assert.equal((await a.call('/api/files/'+first,{method:'DELETE',body:{}})).status,200);
 assert.equal((await a.call('/api/files/'+first)).status,404);assert.equal((await a.upload('Synthetic extra')).status,201);
});

test('total byte quota and bounded request size prevent oversized storage',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.login();
 for(let i=0;i<4;i++){const r=await a.upload(String(i)+'x'.repeat(FILE_LIMITS.fileBytes-1));assert.equal(r.status,201);}
 assert.equal((await a.upload('Synthetic extra')).data.error.code,'file_total');
 const oversized=await a.call('/api/files',{method:'POST',body:'x'.repeat(800000)});assert.equal(oversized.status,413);
 assert.equal((await a.call('/api/files')).data.usage.bytes,FILE_LIMITS.totalBytes);
});

test('profile updates allow compact preference but reject role escalation',async t=>{
 const {app}=await laboratory(t),a=client(app);await a.login();
 const update=await a.call('/api/profile',{method:'PATCH',body:{compact:true}});assert.equal(update.status,200);assert.equal(update.data.user.compact,true);
 assert.equal((await a.call('/api/profile',{method:'PATCH',body:{compact:false,role:'admin'}})).status,400);
 const read=await a.bootstrap();assert.equal(read.data.user.compact,true);assert.equal(read.data.user.role,'member');
});

test('logout revokes old cookie and account deletion removes files and all sessions',async t=>{
 const {app}=await laboratory(t),a=client(app),second=client(app);await a.login();await second.login();const saved=await a.upload(),oldCookie=a.cookie,oldCsrf=a.csrf;
 const logout=await a.call('/api/auth/logout',{method:'POST',body:{}});assert.equal(logout.data.authenticated,false);assert.notEqual(a.cookie,oldCookie);
 const stale=client(app);stale.cookie=oldCookie;stale.csrf=oldCsrf;assert.equal((await stale.call('/api/files')).status,401);
 await a.login();assert.equal((await a.call('/api/files')).data.files.length,1);
 assert.equal((await a.call('/api/account',{method:'DELETE',body:{confirmation:'DELETE'}})).data.deleted,true);
 assert.equal((await second.call('/api/files/'+saved.data.file.id)).status,401);assert.equal((await a.bootstrap()).data.authenticated,false);
 await a.login();assert.equal((await a.call('/api/files')).data.files.length,0);
});

test('account deletion requires exact confirmation and recent authentication',async t=>{
 const {app,advance}=await laboratory(t),a=client(app);await a.login();
 assert.equal((await a.call('/api/account',{method:'DELETE',body:{confirmation:'yes'}})).status,400);advance(300001);
 const old=await a.call('/api/account',{method:'DELETE',body:{confirmation:'DELETE'}});assert.equal(old.status,403);assert.equal(old.data.error.code,'reauthentication');
 assert.equal((await a.bootstrap()).data.authenticated,true);
});

test('session expiry and clock rollback fail closed',async t=>{
 const {app,advance,set}=await laboratory(t),a=client(app);await a.login();advance(1800001);assert.equal((await a.call('/api/files')).status,401);assert.equal((await a.bootstrap()).data.authenticated,false);
 await a.login();set(INITIAL-1);assert.equal((await a.call('/api/files')).status,401);assert.equal((await a.bootstrap()).data.authenticated,false);
});

test('events are owner scoped and exclude email, tokens and file contents',async t=>{
 const {app}=await laboratory(t),a=client(app),b=client(app);const login=await a.login('alpha@example.test');await b.login('beta@example.test');const saved=await a.upload('SYNTHETIC private test payload');
 const events=await a.call('/api/events');assert.ok(events.data.events.some(x=>x.action==='file_saved'&&x.resource_id===saved.data.file.id));
 const text=JSON.stringify(events.data);for(const secret of ['alpha@example.test',login.mailbox.code,a.cookie.split('=')[1],'private test payload'])assert.equal(text.includes(secret),false);
 assert.equal(JSON.stringify((await b.call('/api/events')).data).includes(saved.data.file.id),false);
});

test('security headers are applied to API and errors without disclosing internals',async t=>{
 const {app}=await laboratory(t),a=client(app);
 for(const path of ['/api/health','/api/files']){const r=await a.call(path);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('x-frame-options'),'DENY');assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/u);}
 const error=await a.call('/api/files');assert.equal(error.data.error.code,'authentication');assert.doesNotMatch(JSON.stringify(error.data),/sqlite|stack|\/workspace/u);
});

test('static serving only exposes allowlisted files, blocks traversal and symlinks',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'athenos-static-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const dist=join(directory,'dist'),portal=join(directory,'portal');await mkdir(dist);await mkdir(portal);
 await writeFile(join(dist,'index.html'),'<!doctype html><html lang="ru"><body>demo</body></html>');await writeFile(join(portal,'index.html'),'<html><body>portal</body></html>');await writeFile(join(directory,'secret.txt'),'private');await symlink(join(directory,'secret.txt'),join(dist,'style.css'));
 const {app}=await laboratory(t,{distDir:dist,portalDir:portal});
 const index=await rawRequest(app,'/');assert.equal(index.status,200);assert.match(index.text,/data-server-lab="true"/u);assert.match(index.headers['content-security-policy'],/connect-src 'none'/u);
 const port=await rawRequest(app,'/portal/');assert.equal(port.status,200);assert.match(port.headers['content-security-policy'],/connect-src 'self'/u);
 for(const path of ['/style.css','/../secret.txt','/..%2fsecret.txt','/%2e%2e/secret.txt','/.athenos-data/laboratory.sqlite','/server/app.mjs','/docs/INCIDENTS.md'])assert.equal((await rawRequest(app,path)).status,404);
});

test('SQLite persists owned files and hashed sessions across restart; raw OTP/session are absent',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'athenos-persist-'));t.after(()=>rm(directory,{recursive:true,force:true}));const dbPath=join(directory,'private','lab.sqlite');
 let app=createApp({origin:'http://127.0.0.1:0',dbPath,now:()=>INITIAL});await app.listen({port:0});
 const a=client(app),login=await a.login(),file=await a.upload();const rawSession=a.cookie.split('=')[1],oldCookie=a.cookie;
 await app.close();const dbBytes=await readFile(dbPath);assert.equal(dbBytes.includes(Buffer.from(login.mailbox.code)),false);assert.equal(dbBytes.includes(Buffer.from(rawSession)),false);assert.equal((await stat(dbPath)).mode&0o777,0o600);assert.equal((await stat(join(directory,'private'))).mode&0o777,0o700);
 app=createApp({origin:'http://127.0.0.1:0',dbPath,now:()=>INITIAL+1000});await app.listen({port:0});t.after(()=>app.close());
 const again=client(app);again.cookie=oldCookie;const session=await again.bootstrap();assert.equal(session.data.authenticated,true);const list=await again.call('/api/files');assert.equal(list.data.files[0].id,file.data.file.id);
 const db=new DatabaseSync(dbPath);try{const row=db.prepare('SELECT id FROM sessions WHERE user_id IS NOT NULL').get();assert.match(row.id,/^[a-f0-9]{64}$/u);}finally{db.close();}
});

test('request throttling is persisted and cannot be bypassed with another guest cookie',async t=>{
 const {app,advance}=await laboratory(t),a=client(app);await a.bootstrap();
 for(let i=0;i<8;i++){assert.equal((await a.call('/api/auth/request',{method:'POST',body:{email:'rate@example.test',consent:true}})).status,202);advance(30001);}
 const b=client(app);await b.bootstrap();const limited=await b.call('/api/auth/request',{method:'POST',body:{email:'rate@example.test',consent:true}});assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('retry-after'))>0);
});

test('database refuses public directories and symlinked runtime paths',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'athenos-path-'));t.after(()=>rm(directory,{recursive:true,force:true}));const dist=join(directory,'dist');await mkdir(dist);
 assert.throws(()=>createApp({dbPath:join(dist,'runtime.sqlite'),distDir:dist}),/outside public/u);
 const target=join(directory,'target'),alias=join(directory,'alias');await mkdir(target);await symlink(target,alias);
 assert.throws(()=>createApp({dbPath:join(alias,'runtime.sqlite')}),/symlinks/u);
});
