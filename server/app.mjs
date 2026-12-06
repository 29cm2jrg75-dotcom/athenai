/* Local synthetic account/file laboratory. No email transport or production mode. */
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {mkdirSync,chmodSync,existsSync,lstatSync,realpathSync} from 'node:fs';
import {dirname,resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectFileBytes,FILE_LIMITS} from '../dist/files.mjs';
import {DISTRIBUTION_FILES} from '../scripts/distribution-files.mjs';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const SESSION_MS=30*60*1000;
const CODE_MS=10*60*1000;
const FRESH_MS=5*60*1000;
const BODY_MAX=Math.ceil(FILE_LIMITS.fileBytes/3)*4+2048;
const MAX_SESSIONS=2000;
const MAX_USERS=1000;
const MAX_EVENTS=200;
const SAFE_ID=/^[a-f0-9-]{36}$/u;
const SAFE_TOKEN=/^[A-Za-z0-9_-]{43}$/u;
const LOOPBACK=new Set(['127.0.0.1','localhost','[::1]']);
const MIME={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.mjs':'text/javascript;charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.md':'text/plain;charset=utf-8','.txt':'text/plain;charset=utf-8','.zip':'application/zip','.json':'application/json;charset=utf-8','.xml':'application/xml;charset=utf-8','.mp4':'video/mp4','.vtt':'text/vtt;charset=utf-8'};
const STATIC_FILES=new Set(['index.html','style.css','favicon.svg','athenos-mark.png','app.mjs','core.mjs','seed.mjs','matrix.mjs','telemetry.mjs','planning.mjs','public-demo.mjs','workspace-store.mjs','reliability.mjs','progress.mjs','reliability-ui.mjs','reliability.css','insights.mjs','guardian.mjs','centerfx.mjs','mission.mjs','mission-ui.mjs','share.mjs','share-ui.mjs','locales.mjs','i18n.mjs','access.mjs','access-ui.mjs','access.css','files.mjs','files-ui.mjs','files.css','AthenOS_Source.zip','SELF_HOSTING.md','SERVER_GUIDE.md','GLOSSARY.md','DEVELOPMENT.md','LICENSE.txt']);
const PORTAL_FILES=new Set(['index.html','portal.mjs','portal.css','favicon.svg']);
for(const name of DISTRIBUTION_FILES)STATIC_FILES.add(name);
const ERROR_TEXT={authentication:'Sign in to continue.',csrf:'Request verification failed.',origin:'Request origin is not allowed.',host:'Request host is not allowed.',schema:'Request fields are invalid.',content_type:'Use application/json.',body_size:'Request body is too large.',rate_limit:'Too many requests. Try again later.',email:'Use a fictional address at example.test.',consent:'Confirm synthetic data only.',challenge:'Request a new local code.',code_expired:'The code has expired. Request a new one.',code_invalid:'The code is invalid.',code_attempts:'The attempt limit was reached. Request a new code.',reauthentication:'Sign in again before deleting the account.',file_count:'File count limit reached.',file_total:'Total file size limit reached.',not_found:'Resource not found.',integrity:'Stored file integrity could not be verified.',unavailable:'The local service is unavailable.',method:'Method not allowed.',session_active:'Sign out before starting another account.',capacity:'The local laboratory capacity has been reached.'};

class ApiError extends Error{constructor(status,code,retryAfter){super(ERROR_TEXT[code]||'The file did not pass validation.');this.status=status;this.code=code;this.retryAfter=retryAfter;}}
const fail=(status,code,retryAfter)=>{throw new ApiError(status,code,retryAfter);};
const token=()=>randomBytes(32).toString('base64url');
const digest=value=>createHash('sha256').update(value).digest('hex');
const iso=value=>new Date(value).toISOString();
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const exact=(value,keys)=>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))fail(400,'schema');return value;};

export function normalizeLabEmail(value){
 if(typeof value!=='string'||value.length>60)return null;
 const email=value.trim().toLowerCase();
 return /^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?@example\.test$/u.test(email)&&!email.includes('..')?email:null;
}

export function validateOrigin(value){
 let origin;try{origin=new URL(value);}catch{throw Error('ATHENOS_ORIGIN must be an explicit loopback origin.');}
 if(!['http:','https:'].includes(origin.protocol)||!LOOPBACK.has(origin.hostname)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Only an explicit loopback HTTP(S) origin is supported by this laboratory.');
 return origin;
}

function prepareDatabasePath(dbPath,distDir,portalDir){
 if(dbPath===':memory:')return dbPath;
 const path=resolve(dbPath),folder=dirname(path);
 for(const root of [distDir,portalDir])if(path===root||path.startsWith(root+sep))throw Error('Runtime data must be outside public static directories.');
 mkdirSync(folder,{recursive:true,mode:0o700});
 if(realpathSync(folder)!==folder||lstatSync(folder).isSymbolicLink())throw Error('Runtime directory symlinks are not supported.');
 chmodSync(folder,0o700);
 if(existsSync(path)&&(!lstatSync(path).isFile()||lstatSync(path).isSymbolicLink()))throw Error('Database path must be a regular file.');
 return path;
}

/** The database stores synthetic users. A local mailbox is not proof of email ownership. */
export function createApp({origin='http://127.0.0.1:8000',dbPath=':memory:',now=Date.now,distDir=resolve(ROOT,'dist'),portalDir=resolve(ROOT,'server/public'),mode='lab',allowManagedPreview=false}={}){
 if(mode!=='lab')throw Error('Production and external email delivery are not implemented. Only lab mode is available.');
 let configuredOrigin=validateOrigin(origin);
 distDir=resolve(distDir);portalDir=resolve(portalDir);
 const databasePath=prepareDatabasePath(dbPath,distDir,portalDir);
 const db=new DatabaseSync(databasePath,{enableForeignKeyConstraints:true,enableDoubleQuotedStringLiterals:false,allowExtension:false,defensive:true,timeout:1000});
 if(databasePath!==':memory:')chmodSync(databasePath,0o600);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
 db.exec([
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,compact INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,next_file_index INTEGER NOT NULL DEFAULT 1)',
  'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,csrf TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,authenticated_at INTEGER)',
  'CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY,session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,email TEXT NOT NULL,code_hash TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,consumed INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS rates (id TEXT PRIMARY KEY,count INTEGER NOT NULL,ends_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,extension TEXT NOT NULL,size INTEGER NOT NULL,sha256 TEXT NOT NULL,body BLOB NOT NULL,created_at INTEGER NOT NULL,UNIQUE(user_id,sha256))',
  'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,action TEXT NOT NULL,outcome TEXT NOT NULL,resource_id TEXT,at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS idx_events_user_time ON events(user_id,at)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at)',
  'CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id)'
 ].join(';'));
 const labCodes=new Map();
 let server=null,closed=false;
 const cookieName=()=>configuredOrigin.protocol==='https:'?'__Host-athenos_lab_session':'athenos_lab_session';
 const timestamp=()=>{const value=now();if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid server clock.');return value;};
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};

 function cleanup(at){
  db.prepare('DELETE FROM sessions WHERE expires_at<=? OR created_at>?').run(at,at);
  db.prepare('DELETE FROM rates WHERE ends_at<=?').run(at);
  db.prepare('DELETE FROM challenges WHERE expires_at<=? OR created_at>?').run(at,at);
  for(const [id,value] of labCodes)if(value.expires_at<=at||!db.prepare('SELECT id FROM challenges WHERE id=? AND consumed=0').get(id))labCodes.delete(id);
 }
 function rate(key,maximum,windowMs,at){
  const id=digest(key),row=db.prepare('SELECT count,ends_at FROM rates WHERE id=?').get(id);
  if(row&&row.ends_at>at){if(row.count>=maximum)fail(429,'rate_limit',Math.max(1,Math.ceil((row.ends_at-at)/1000)));db.prepare('UPDATE rates SET count=count+1 WHERE id=?').run(id);}
  else db.prepare('INSERT OR REPLACE INTO rates(id,count,ends_at) VALUES(?,1,?)').run(id,at+windowMs);
 }
 function audit(userId,action,resourceId=null,outcome='confirmed',at=timestamp()){
  db.prepare('INSERT INTO events(id,user_id,action,outcome,resource_id,at) VALUES(?,?,?,?,?,?)').run(randomUUID(),userId,action,outcome,resourceId,at);
  db.prepare('DELETE FROM events WHERE user_id=? AND id NOT IN (SELECT id FROM events WHERE user_id=? ORDER BY at DESC,rowid DESC LIMIT ?)').run(userId,userId,MAX_EVENTS);
 }
 function sessionCookie(res,raw,at){
  const parts=[cookieName()+'='+raw,'Path=/','HttpOnly','SameSite=Strict','Max-Age='+Math.floor(SESSION_MS/1000)];
  if(configuredOrigin.protocol==='https:')parts.push('Secure');
  res.setHeader('Set-Cookie',parts.join('; '));
 }
 function createSession(res,at,userId=null){
  if(db.prepare('SELECT count(*) AS n FROM sessions').get().n>=MAX_SESSIONS)fail(503,'capacity');
  const raw=token(),row={id:digest(raw),user_id:userId,csrf:token(),created_at:at,expires_at:at+SESSION_MS,authenticated_at:userId?at:null};
  db.prepare('INSERT INTO sessions(id,user_id,csrf,created_at,expires_at,authenticated_at) VALUES(?,?,?,?,?,?)').run(row.id,row.user_id,row.csrf,row.created_at,row.expires_at,row.authenticated_at);
  sessionCookie(res,raw,at);return row;
 }
 function currentSession(req,at){
  const values=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName()+'='));
  if(values.length!==1)return null;
  const raw=values[0].slice(cookieName().length+1);if(!SAFE_TOKEN.test(raw))return null;
  return db.prepare('SELECT * FROM sessions WHERE id=? AND expires_at>? AND created_at<=?').get(digest(raw),at,at)||null;
 }
 function publicUser(row){return row?{id:row.id,email:row.email,role:'member',compact:!!row.compact,created_at:iso(row.created_at)}:null;}
 function sessionData(session,at){
  const user=session.user_id?db.prepare('SELECT * FROM users WHERE id=?').get(session.user_id):null;
  const pending=!user?db.prepare('SELECT id,email,expires_at FROM challenges WHERE session_id=? AND consumed=0 AND expires_at>?').get(session.id,at):null;
  return {mode:'lab',csrf_token:session.csrf,authenticated:!!user,user:publicUser(user),pending:pending?{challenge_id:pending.id,email:pending.email,expires_at:iso(pending.expires_at)}:null,capabilities:{email_delivery:false,server_storage:true,production:false},limits:{...FILE_LIMITS},session_expires_at:iso(session.expires_at)};
 }
 function publicFile(row){return {id:row.id,name:row.name,extension:row.extension,size:row.size,sha256:row.sha256,synthetic:true,created_at:iso(row.created_at)};}
 function requireSession(req,at){const session=currentSession(req,at);if(!session)fail(401,'authentication');return session;}
 function requireUser(session){if(!session.user_id)fail(401,'authentication');return session.user_id;}
 function checkCsrf(req,session){if(!equal(req.headers['x-csrf-token'],session.csrf))fail(403,'csrf');}
 function hostAndOrigin(req,isMutation,isApi){
  let hostCount=0;for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()==='host')hostCount++;
  if(hostCount!==1||typeof req.headers.host!=='string'||req.headers.host.toLowerCase()!==configuredOrigin.host.toLowerCase())fail(421,'host');
  if(isApi&&req.headers['sec-fetch-site']==='cross-site')fail(403,'origin');
  if(isApi&&req.headers.origin!==undefined&&req.headers.origin!==configuredOrigin.origin)fail(403,'origin');
  if(isMutation&&req.headers.origin!==configuredOrigin.origin)fail(403,'origin');
 }
 function headers(res,portal=false){
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src "+(portal?"'self'":"'none'")+"; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
 }
 function json(res,status,value){res.statusCode=status;res.setHeader('Content-Type','application/json;charset=utf-8');res.end(JSON.stringify(value));}
 async function body(req){
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(req.headers['content-type']||''))fail(415,'content_type');
  const length=req.headers['content-length'];if(length&&(!/^\d+$/u.test(length)||Number(length)>BODY_MAX)){req.resume();fail(413,'body_size');}
  const chunks=[];let size=0;
  await new Promise((resolvePromise,reject)=>{
   let finished=false;
   const rejectBody=error=>{if(finished)return;finished=true;chunks.length=0;req.off('data',collect);req.resume();reject(error);};
   const collect=chunk=>{size+=chunk.length;if(size>BODY_MAX){rejectBody(new ApiError(413,'body_size'));return;}chunks.push(chunk);};
   req.on('data',collect);
   req.on('end',()=>{if(!finished){finished=true;resolvePromise();}});
   req.on('aborted',()=>rejectBody(new ApiError(400,'schema')));req.on('error',()=>rejectBody(new ApiError(400,'schema')));
  });
  let value;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{fail(400,'schema');}
  if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'schema');return value;
 }

 async function api(req,res,path){
  const method=req.method;let at=timestamp();cleanup(at);
  if(path==='/api/health'&&method==='GET')return json(res,200,{status:'ok',mode:'lab',email_delivery:false,production:false});
  if(path==='/api/session'&&method==='GET'){
   let session=currentSession(req,at);
   if(!session){rate('bootstrap-global',2000,60*60*1000,at);rate('bootstrap-ip:'+digest(req.socket.remoteAddress||'unknown'),120,60*60*1000,at);session=createSession(res,at);}
   return json(res,200,sessionData(session,at));
  }
  let session=requireSession(req,at);const mutation=!['GET','HEAD'].includes(method);let requestBody;
  if(mutation){
   checkCsrf(req,session);rate('mutation:'+session.id,120,60*1000,at);
   requestBody=await body(req);
   // Body receipt is asynchronous: logout, expiry or deletion can happen while it arrives.
   // Re-read authorization and time after that trust boundary, before any resource mutation.
   at=timestamp();cleanup(at);session=requireSession(req,at);checkCsrf(req,session);
  }
  if(path==='/api/auth/request'&&method==='POST'){
   if(session.user_id)fail(409,'session_active');
   const data=exact(requestBody,['email','consent']);if(data.consent!==true)fail(400,'consent');
   const email=normalizeLabEmail(data.email);if(!email)fail(400,'email');
   const previous=db.prepare('SELECT id,created_at FROM challenges WHERE session_id=?').get(session.id);
   if(previous&&at-previous.created_at<30000)fail(429,'rate_limit',Math.ceil((30000-(at-previous.created_at))/1000));
   rate('request-global',1000,60*60*1000,at);rate('request-email:'+email,8,60*60*1000,at);rate('request-session:'+session.id,8,60*60*1000,at);
   const id=randomUUID(),code=token();
   tx(()=>{db.prepare('DELETE FROM challenges WHERE session_id=?').run(session.id);db.prepare('INSERT INTO challenges(id,session_id,email,code_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)').run(id,session.id,email,digest(code),at,at+CODE_MS);});
   if(previous)labCodes.delete(previous.id);labCodes.set(id,{code,expires_at:at+CODE_MS});
   return json(res,202,{accepted:true,email,challenge_id:id,expires_at:iso(at+CODE_MS),retry_after:30});
  }
  if(path==='/api/lab/code'&&method==='GET'){
   if(session.user_id)fail(404,'challenge');
   const pending=db.prepare('SELECT id,expires_at FROM challenges WHERE session_id=? AND consumed=0 AND expires_at>?').get(session.id,at);
   const local=pending&&labCodes.get(pending.id);if(!local)fail(404,'challenge');
   return json(res,200,{code:local.code,challenge_id:pending.id,expires_at:iso(pending.expires_at),delivery:'local_lab_only'});
  }
  if(path==='/api/auth/verify'&&method==='POST'){
   if(session.user_id)fail(409,'session_active');
   const data=exact(requestBody,['challenge_id','code']);if(typeof data.challenge_id!=='string'||!SAFE_ID.test(data.challenge_id)||typeof data.code!=='string'||data.code.length>128)fail(400,'schema');
   const challenge=db.prepare('SELECT * FROM challenges WHERE id=? AND session_id=?').get(data.challenge_id,session.id);
   if(!challenge)fail(400,'challenge');
   if(challenge.attempts>=5)fail(429,'code_attempts');
   if(challenge.consumed||challenge.expires_at<=at||challenge.created_at>at)fail(400,'code_expired');
   if(!SAFE_TOKEN.test(data.code)||!equal(digest(data.code),challenge.code_hash)){
    db.prepare('UPDATE challenges SET attempts=attempts+1 WHERE id=?').run(challenge.id);
    if(challenge.attempts+1>=5){labCodes.delete(challenge.id);fail(429,'code_attempts');}fail(400,'code_invalid');
   }
   let newSession;
   tx(()=>{
    let user=db.prepare('SELECT * FROM users WHERE email=?').get(challenge.email);
    if(!user){if(db.prepare('SELECT count(*) AS n FROM users').get().n>=MAX_USERS)fail(503,'capacity');const id=randomUUID();db.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,?)').run(id,challenge.email,at);user=db.prepare('SELECT * FROM users WHERE id=?').get(id);audit(user.id,'account_created',null,'confirmed',at);}
    db.prepare('DELETE FROM sessions WHERE id=?').run(session.id);
    newSession=createSession(res,at,user.id);audit(user.id,'signed_in',null,'confirmed',at);
   });
   labCodes.delete(challenge.id);return json(res,200,sessionData(newSession,at));
  }
  if(path==='/api/auth/logout'&&method==='POST'){
   exact(requestBody,[]);
   const pending=db.prepare('SELECT id FROM challenges WHERE session_id=?').get(session.id);
   const newSession=tx(()=>{if(session.user_id)audit(session.user_id,'signed_out',null,'confirmed',at);db.prepare('DELETE FROM sessions WHERE id=?').run(session.id);return createSession(res,at);});
   if(pending)labCodes.delete(pending.id);return json(res,200,sessionData(newSession,at));
  }
  if(path==='/api/account'&&method==='DELETE'){
   const userId=requireUser(session),data=exact(requestBody,['confirmation']);if(data.confirmation!=='DELETE')fail(400,'schema');
   if(!session.authenticated_at||at-session.authenticated_at>FRESH_MS||session.authenticated_at>at)fail(403,'reauthentication');
   const newSession=tx(()=>{db.prepare('DELETE FROM users WHERE id=?').run(userId);return createSession(res,at);});
   return json(res,200,{...sessionData(newSession,at),deleted:true});
  }
  if(path==='/api/profile'&&method==='PATCH'){
   const userId=requireUser(session),data=exact(requestBody,['compact']);if(typeof data.compact!=='boolean')fail(400,'schema');
   tx(()=>{db.prepare('UPDATE users SET compact=? WHERE id=?').run(data.compact?1:0,userId);audit(userId,'profile_updated',null,'confirmed',at);});
   return json(res,200,sessionData(session,at));
  }
  if(path==='/api/files'&&method==='GET'){
   const userId=requireUser(session),rows=db.prepare('SELECT id,name,extension,size,sha256,created_at FROM files WHERE user_id=? ORDER BY created_at,id').all(userId);
   return json(res,200,{files:rows.map(publicFile),usage:{count:rows.length,bytes:rows.reduce((sum,row)=>sum+row.size,0)},limits:{...FILE_LIMITS}});
  }
  if(path==='/api/files'&&method==='POST'){
   const userId=requireUser(session),data=exact(requestBody,['name','content_base64','synthetic']);
   if(typeof data.content_base64!=='string'||data.content_base64.length>Math.ceil(FILE_LIMITS.fileBytes/3)*4||!data.content_base64.length||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(data.content_base64))fail(400,'schema');
   const bytes=Buffer.from(data.content_base64,'base64');if(bytes.toString('base64')!==data.content_base64)fail(400,'schema');
   const inspected=inspectFileBytes({name:data.name,bytes,declaredSynthetic:data.synthetic});if(!inspected.ok)fail(400,'file_'+inspected.code);
   const sha256=digest(bytes);
   const result=tx(()=>{
    const duplicate=db.prepare('SELECT * FROM files WHERE user_id=? AND sha256=?').get(userId,sha256);if(duplicate)return {file:publicFile(duplicate),duplicate:true};
    const quota=db.prepare('SELECT count(*) AS n,coalesce(sum(size),0) AS bytes FROM files WHERE user_id=?').get(userId);
    if(quota.n>=FILE_LIMITS.count)fail(409,'file_count');if(quota.bytes+bytes.length>FILE_LIMITS.totalBytes)fail(409,'file_total');
    const user=db.prepare('SELECT next_file_index FROM users WHERE id=?').get(userId);if(user.next_file_index>999999)fail(503,'capacity');
    const id=randomUUID(),name='demo-file-'+String(user.next_file_index).padStart(4,'0')+'.'+inspected.extension;
    db.prepare('INSERT INTO files(id,user_id,name,extension,size,sha256,body,created_at) VALUES(?,?,?,?,?,?,?,?)').run(id,userId,name,inspected.extension,bytes.length,sha256,bytes,at);
    db.prepare('UPDATE users SET next_file_index=next_file_index+1 WHERE id=?').run(userId);audit(userId,'file_saved',id,'confirmed',at);
    return {file:publicFile(db.prepare('SELECT * FROM files WHERE id=? AND user_id=?').get(id,userId)),duplicate:false};
   });
   return json(res,result.duplicate?200:201,result);
  }
  const fileRoute=/^\/api\/files\/([a-f0-9-]{36})(\/download)?$/u.exec(path);
  if(fileRoute){
   const userId=requireUser(session),id=fileRoute[1];
   const row=db.prepare('SELECT * FROM files WHERE id=? AND user_id=?').get(id,userId);if(!row)fail(404,'not_found');
   if(method==='GET'&&fileRoute[2]){
    if(row.body.length!==row.size||!equal(digest(row.body),row.sha256))fail(500,'integrity');
    res.statusCode=200;res.setHeader('Content-Type','application/octet-stream');res.setHeader('Content-Length',row.size);res.setHeader('Content-Disposition','attachment; filename="'+row.name+'"');res.setHeader('X-Content-SHA256',row.sha256);return res.end(Buffer.from(row.body));
   }
   if(method==='GET'&&!fileRoute[2])return json(res,200,{file:publicFile(row)});
   if(method==='DELETE'&&!fileRoute[2]){exact(requestBody,[]);tx(()=>{db.prepare('DELETE FROM files WHERE id=? AND user_id=?').run(id,userId);audit(userId,'file_deleted',id,'confirmed',at);});return json(res,200,{deleted:true,id});}
   fail(405,'method');
  }
  if(path==='/api/events'&&method==='GET'){
   const userId=requireUser(session),events=db.prepare('SELECT id,action,outcome,resource_id,at FROM events WHERE user_id=? ORDER BY at DESC,rowid DESC LIMIT ?').all(userId,MAX_EVENTS);
   return json(res,200,{events:events.map(row=>({...row,at:iso(row.at)}))});
  }
  fail(404,'not_found');
 }

 async function staticFile(req,res,path){
  if(!['GET','HEAD'].includes(req.method))fail(405,'method');
  const portal=path==='/portal'||path.startsWith('/portal/'),root=portal?portalDir:distDir;
   let name=portal?path.replace(/^\/portal\/?/u,''):path.slice(1);if(!name)name='index.html';
   if(!portal&&name.endsWith('/'))name+='index.html';
   if(!(portal?PORTAL_FILES:STATIC_FILES).has(name)||name.includes('\\')||name.split('/').some(part=>!part||part==='.'||part==='..'))fail(404,'not_found');
  const absolute=resolve(root,name);
  let stat;try{stat=await lstat(absolute);if(!stat.isFile()||stat.isSymbolicLink()||await realpath(absolute)!==absolute)fail(404,'not_found');}catch(error){if(error instanceof ApiError)throw error;fail(404,'not_found');}
  let payload=await readFile(absolute);if(!portal&&name==='index.html')payload=Buffer.from(payload.toString('utf8').replace('<html ','<html data-server-lab="true" '));
  headers(res,portal);res.statusCode=200;res.setHeader('Content-Type',MIME[extname(name)]||'application/octet-stream');res.setHeader('Content-Length',payload.length);
   if(!portal&&/^(?:en\/)?embed\/[a-z-]+\/index\.html$/.test(name)){
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors *");
   }
   if(name.endsWith('.zip')||name.endsWith('.md')||name==='LICENSE.txt')res.setHeader('Content-Disposition','attachment; filename="'+name.split('/').at(-1)+'"');
  return res.end(req.method==='HEAD'?undefined:payload);
 }

 async function handler(req,res){
  headers(res,false);
  try{
   if(closed)fail(503,'unavailable');
   const raw=req.url||'/';if(!raw.startsWith('/')||raw.startsWith('//')||raw.includes('\\')||/%(?:2e|2f|5c|00)/iu.test(raw))fail(404,'not_found');
   const url=new URL(raw,configuredOrigin),path=url.pathname,isApi=path==='/api'||path.startsWith('/api/');
   if(raw.split('?')[0].split('/').some(segment=>segment==='..'||segment==='.'||segment.startsWith('.')))fail(404,'not_found');
   if(url.search&&isApi)fail(400,'schema');
   hostAndOrigin(req,!['GET','HEAD'].includes(req.method),isApi);
   if(isApi)await api(req,res,path);else await staticFile(req,res,path);
  }catch(error){
   if(res.writableEnded||res.destroyed)return;
   if(res.headersSent){res.destroy();return;}
   // A session cookie staged inside a transaction must not escape after rollback.
   res.removeHeader('Set-Cookie');
   // Reject unfinished bodies without retaining a reusable connection for more input.
   if(!req.complete){res.setHeader('Connection','close');req.resume();}
   const known=error instanceof ApiError;if(known&&error.retryAfter)res.setHeader('Retry-After',String(error.retryAfter));
   json(res,known?error.status:500,{error:{code:known?error.code:'unavailable',message:known?error.message:ERROR_TEXT.unavailable}});
  }
 }
 async function listen({host='127.0.0.1',port=8000}={}){
  if(server)throw Error('The local laboratory is already listening.');
  if(!['127.0.0.1','localhost','::1'].includes(host)&&!(allowManagedPreview===true&&host==='0.0.0.0'))throw Error('Only loopback binding is allowed outside the managed preview.');
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid local port.');
  server=createServer({maxHeaderSize:8192},handler);server.requestTimeout=10000;server.headersTimeout=10000;server.keepAliveTimeout=2000;server.maxRequestsPerSocket=100;
  await new Promise((resolvePromise,reject)=>{server.once('error',reject);server.listen(port,host,resolvePromise);});
  if(configuredOrigin.port==='0')configuredOrigin.port=String(server.address().port);
  return {origin:configuredOrigin.origin,address:server.address()};
 }
 async function close(){
  if(closed)return;closed=true;labCodes.clear();
  if(server){server.closeIdleConnections();if(server.listening)await new Promise((resolvePromise,reject)=>server.close(error=>error?reject(error):resolvePromise()));server=null;}
  db.close();
 }
 return {handler,listen,close,get origin(){return configuredOrigin.origin;}};
}
