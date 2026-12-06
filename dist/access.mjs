/** Synthetic access state machine. No identity proof, server authorization, mail or credentials. */
export const ACCESS_STORAGE_KEY='athenos.access.public-demo.v1';
export const ACCESS_LIMITS=Object.freeze({codeSeconds:180,resendSeconds:30,maxAttempts:3,sessionSeconds:1800});
const roles=new Set(['viewer','designer']);
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const only=(value,keys)=>object(value)&&Object.keys(value).every(key=>keys.includes(key));
const time=value=>typeof value==='string'&&/^2030-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,19)===value.slice(0,19);
const add=(value,seconds)=>new Date(Date.parse(value)+seconds*1000).toISOString();
const fail=(state,code)=>({ok:false,state:clone(state),code});
const record=(state,type,at)=>{state.events.push({type,at});state.events=state.events.slice(-20);return state;};
const good=state=>({ok:true,state,code:'ok'});
export function normalizeDemoEmail(value){if(typeof value!=='string')return null;const normalized=value.trim().toLowerCase();return /^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?@example\.test$/.test(normalized)?normalized:null;}
export function createAccessState(){return {schema_version:1,public_demo:true,profile:null,pending:null,session:null,events:[]};}
function validProfile(profile){return profile===null||(only(profile,['profile_id','email','role','synthetic','created_at','preferences'])&&profile.synthetic===true&&typeof profile.email==='string'&&normalizeDemoEmail(profile.email)===profile.email&&profile.profile_id==='DEMO-'+profile.email.split('@')[0]&&roles.has(profile.role)&&time(profile.created_at)&&only(profile.preferences,['hints','compact'])&&typeof profile.preferences.hints==='boolean'&&typeof profile.preferences.compact==='boolean');}
export function validateAccessState(state){
 const errors=[];
 if(!only(state,['schema_version','public_demo','profile','pending','session','events'])||state.schema_version!==1||state.public_demo!==true)return {ok:false,errors:['schema']};
 if(!validProfile(state.profile))errors.push('profile');
 const p=state.pending;
 if(p!==null&&(!only(p,['intent','email','role','code','issued_at','expires_at','attempts'])||!['register','login'].includes(p.intent)||typeof p.email!=='string'||normalizeDemoEmail(p.email)!==p.email||!roles.has(p.role)||typeof p.code!=='string'||!/^\d{6}$/.test(p.code)||!time(p.issued_at)||!time(p.expires_at)||Date.parse(p.expires_at)-Date.parse(p.issued_at)!==ACCESS_LIMITS.codeSeconds*1000||!Number.isInteger(p.attempts)||p.attempts<0||p.attempts>ACCESS_LIMITS.maxAttempts))errors.push('pending');
 const s=state.session;
 if(s!==null&&(!only(s,['profile_id','issued_at','expires_at','synthetic'])||!state.profile||s.profile_id!==state.profile.profile_id||s.synthetic!==true||!time(s.issued_at)||!time(s.expires_at)||Date.parse(s.expires_at)-Date.parse(s.issued_at)!==ACCESS_LIMITS.sessionSeconds*1000))errors.push('session');
 if(s!==null&&p!==null)errors.push('state');
 if(!Array.isArray(state.events)||state.events.length>20||state.events.some(e=>!only(e,['type','at'])||!['requested','registered','signed_in','signed_out','wrong_code','locked','preferences','cancelled'].includes(e.type)||!time(e.at)))errors.push('events');
 return {ok:errors.length===0,errors};
}
function checked(state,nowISO){return validateAccessState(state).ok&&time(nowISO);}
export function requestAccess(state,{intent,email,role='viewer',consent=false,code,nowISO}={}){
 if(!checked(state,nowISO)||!['register','login'].includes(intent)||!/^\d{6}$/.test(String(code))||!roles.has(role))return fail(state,'invalid');
 const normalized=normalizeDemoEmail(email);if(!normalized)return fail(state,'email');
 if(!consent)return fail(state,'consent');
 if(state.session&&accessSession(state,nowISO).active)return fail(state,'active');
 if(intent==='register'&&state.profile)return fail(state,'exists');
 if(intent==='login'&&(!state.profile||state.profile.email!==normalized))return fail(state,'missing');
 const elapsed=state.pending?Date.parse(nowISO)-Date.parse(state.pending.issued_at):Infinity;
 if(elapsed>=0&&elapsed<ACCESS_LIMITS.resendSeconds*1000)return fail(state,'cooldown');
 const expiry=add(nowISO,ACCESS_LIMITS.codeSeconds);if(!time(expiry))return fail(state,'clock');
 const next=clone(state);next.session=null;next.pending={intent,email:normalized,role:intent==='login'?state.profile.role:role,code:String(code),issued_at:nowISO,expires_at:expiry,attempts:0};
 return good(record(next,'requested',nowISO));
}
export function verifyAccess(state,{code,nowISO}={}){
 if(!checked(state,nowISO))return fail(state,'invalid');
 const p=state.pending;if(!p)return fail(state,'no_code');
 const current=Date.parse(nowISO);
 if(current<Date.parse(p.issued_at)||current>=Date.parse(p.expires_at))return fail(state,'expired');
 if(p.attempts>=ACCESS_LIMITS.maxAttempts)return fail(state,'locked');
 if(String(code)!==p.code){const next=clone(state);next.pending.attempts++;const locked=next.pending.attempts>=ACCESS_LIMITS.maxAttempts;return {ok:false,state:record(next,locked?'locked':'wrong_code',nowISO),code:locked?'locked':'wrong_code'};}
 if((p.intent==='register'&&state.profile)||(p.intent==='login'&&state.profile?.email!==p.email))return fail(state,'invalid');
 const expiry=add(nowISO,ACCESS_LIMITS.sessionSeconds);if(!time(expiry))return fail(state,'clock');
 const next=clone(state);
 if(p.intent==='register')next.profile={profile_id:'DEMO-'+p.email.split('@')[0],email:p.email,role:p.role,synthetic:true,created_at:nowISO,preferences:{hints:true,compact:false}};
 next.session={profile_id:next.profile.profile_id,issued_at:nowISO,expires_at:expiry,synthetic:true};next.pending=null;
 return good(record(next,p.intent==='register'?'registered':'signed_in',nowISO));
}
export function accessSession(state,nowISO){if(!validateAccessState(state).ok||!time(nowISO)||!state.session)return {active:false,reason:'guest'};const n=Date.parse(nowISO);return {active:n>=Date.parse(state.session.issued_at)&&n<Date.parse(state.session.expires_at),reason:n<Date.parse(state.session.issued_at)||n>=Date.parse(state.session.expires_at)?'expired':'active'};}
export function signOutAccess(state,nowISO){if(!checked(state,nowISO))return fail(state,'invalid');const next=clone(state);next.pending=null;next.session=null;return good(record(next,'signed_out',nowISO));}
export function cancelAccess(state,nowISO){if(!checked(state,nowISO))return fail(state,'invalid');const next=clone(state);next.pending=null;return good(record(next,'cancelled',nowISO));}
export function updateAccessPreferences(state,{hints,compact,nowISO}={}){if(!checked(state,nowISO)||typeof hints!=='boolean'||typeof compact!=='boolean')return fail(state,'invalid');if(!accessSession(state,nowISO).active)return fail(state,'expired');const next=clone(state);next.profile.preferences={hints,compact};return good(record(next,'preferences',nowISO));}
/** Only a fictional profile is durable. Codes, verification attempts and sessions are memory-only. */
export function accessSnapshot(state){if(!validateAccessState(state).ok)throw new TypeError('Invalid synthetic access state');return {schema_version:1,public_demo:true,profile:clone(state.profile)};}
export function restoreAccessSnapshot(value){if(!only(value,['schema_version','public_demo','profile'])||value.schema_version!==1||value.public_demo!==true||!validProfile(value.profile))throw new TypeError('Invalid synthetic access snapshot');return {...createAccessState(),profile:clone(value.profile)};}
