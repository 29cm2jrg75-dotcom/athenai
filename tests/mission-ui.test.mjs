import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {createInitialState} from '../dist/seed.mjs';
import {createBaseline,createCapsule} from '../dist/mission.mjs';
import {LANGUAGES,formatTaskHeader,getLocale,setLocale,translateText} from '../dist/i18n.mjs';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
const esc=value=>String(value??'').replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Small DOM surface for deterministic event/race checks. This does not claim
// browser layout, native file-picker behavior, or a full browser XSS audit.
async function harness(t){
 const state=createInitialState(),first=state.tasks[0],second=state.tasks[1];
 const firstCapsule=await createCapsule(first,state),secondCapsule=await createCapsule(second,state);
 assert.equal(firstCapsule.ok,true);assert.equal(secondCapsule.ok,true);
 const changes=[],notifications=[],downloads=[],blobs=[],timers=[];let dialog,stored=null,writes=0,egress=0;
 const originalDescriptors=new Map();
 const replace=(name,value)=>{originalDescriptors.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});};
 class Element{
  constructor(tag){this.tagName=tag.toUpperCase();this.nodeType=1;this.childNodes=[];this.attributes=new Map();this.listeners=new Map();this.open=false;this.innerHTML='';}
  setAttribute(key,value){this.attributes.set(key,value);}
  getAttribute(key){return this.attributes.get(key)??null;}
  addEventListener(name,fn){this.listeners.set(name,fn);}
  querySelectorAll(){return [];}
  querySelector(){return {focus(){},click(){}};}
  closest(){return null;}
  matches(){return false;}
  showModal(){this.open=true;}
  close(){this.open=false;this.listeners.get('close')?.();}
  remove(){}
  click(){if(this.tagName==='A')downloads.push({name:this.download,href:this.href});}
 }
 replace('document',{createElement(tag){const element=new Element(tag);if(tag==='dialog')dialog=element;return element;},body:{appendChild(){},append(){}},documentElement:{},querySelectorAll(){return [];},getElementById(){return null;},addEventListener(name,fn){if(name==='change')changes.push(fn);}});
 replace('localStorage',{getItem(){return stored;},setItem(_,value){writes++;stored=value;}});
 replace('fetch',()=>{egress++;throw new Error('No network is permitted in a mission interaction.');});
 const locks={held:false,busy:false,calls:[],request(name,options,callback){
  this.calls.push({name,options});
  if(this.held||this.busy)return Promise.resolve().then(()=>callback(null));
  this.held=true;
  return Promise.resolve().then(()=>callback({name,mode:'exclusive'})).finally(()=>{this.held=false;});
 }};
 replace('navigator',{locks});
 const originalTimeout=globalThis.setTimeout;replace('setTimeout',(...args)=>{const timer=originalTimeout(...args);timers.push(timer);return timer;});
 const originalCreateURL=URL.createObjectURL,originalRevokeURL=URL.revokeObjectURL;
 URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:synthetic-mission-test';};URL.revokeObjectURL=()=>{};
 t.after(()=>{
  for(const timer of timers)clearTimeout(timer);
  for(const [name,descriptor] of originalDescriptors){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
  URL.createObjectURL=originalCreateURL;URL.revokeObjectURL=originalRevokeURL;
  assert.equal(egress,0,'mission interactions must not attempt a network request');
 });
 const url=new URL('../dist/mission-ui.mjs',import.meta.url),source=await readFile(url,'utf8');
 // Keep the actual module code; absolute imports let Node load its dependencies
 // from this in-memory module without writing or transforming project files.
 const rewritten=source.replace(/from '\.\/([^']+)'/gu,(_,name)=>'from '+JSON.stringify(new URL(name,url).href));
 const module=await import('data:text/javascript;base64,'+Buffer.from(rewritten).toString('base64'));
 const createControl=()=>{
  const firstListener=changes.length;
  const control=module.createMissionControl({getState:()=>state,esc,icon:()=>'',renderMain(){},openTask(){},openGuardian(){},notify:(message,error)=>notifications.push({message,error})});
  const listeners=changes.slice(firstListener),ownDialog=dialog;
  const change=target=>listeners.forEach(fn=>fn({target}));
  return {control,dialog:ownDialog,select:id=>change({id:'mission-task-select',value:id}),importFile:file=>change({id:'mission-capsule-input',files:[file]})};
 };
 const main=createControl();
 const asFile=capsule=>({name:'synthetic.json',size:Buffer.byteLength(capsule.json),text:async()=>capsule.json});
 const pauseDigests=()=>{
  const pending=[];
  replace('crypto',{subtle:{digest(...args){return new Promise((resolve,reject)=>pending.push({args,resolve,reject}));}}});
  return {pending,async release(index=0){const item=pending.splice(index,1)[0];assert.ok(item,'an expected digest is pending');item.resolve(await webcrypto.subtle.digest(...item.args));await flush();await flush();}};
 };
 main.select(first.task_id);
 return {state,first,second,firstCapsule,secondCapsule,...main,notifications,downloads,blobs,asFile,pauseDigests,createControl,locks,
  setStored:value=>{stored=value;},getStored:()=>stored,getWrites:()=>writes};
}

test('mission UI discards a late successful inspection after cancel, task switch and reopen',async t=>{
 const h=await harness(t),digest=h.pauseDigests();h.control.open('capsule');
 h.importFile(h.asFile(h.firstCapsule));await flush();assert.equal(digest.pending.length,1);
 h.dialog.close();h.select(h.second.task_id);h.control.open('capsule');
 await digest.release();h.control.refreshLanguage();
 assert.equal(h.control.task().task_id,h.second.task_id);
 assert.equal(h.dialog.innerHTML.includes('mission-result-id'),false,'cancelled inspection must not repopulate the new view');
 assert.equal(h.dialog.innerHTML.includes(h.first.task_id),false);assert.equal(h.downloads.length,0);
});

test('mission UI ignores a late rejected read instead of replacing a newer task result',async t=>{
 const h=await harness(t),digest=h.pauseDigests();let rejectOldRead;
 h.control.open('capsule');h.importFile({name:'synthetic.json',size:100,text:()=>new Promise((_,reject)=>{rejectOldRead=reject;})});
 await flush();assert.equal(typeof rejectOldRead,'function');
 h.dialog.close();h.select(h.second.task_id);h.control.open('capsule');h.importFile(h.asFile(h.secondCapsule));
 await flush();await digest.release();
 assert.ok(h.dialog.innerHTML.includes('mission-result-id" data-no-i18n>'+h.second.task_id));
 rejectOldRead(new Error('Synthetic cancelled file read'));await flush();await flush();h.control.refreshLanguage();
 assert.ok(h.dialog.innerHTML.includes('mission-result-id" data-no-i18n>'+h.second.task_id));
 assert.equal(h.dialog.innerHTML.includes('CAPSULE_READ_FAILED'),false);assert.equal(h.dialog.innerHTML.includes(h.first.task_id),false);
});

test('mission UI never starts a download when its final verification is cancelled',async t=>{
 const h=await harness(t),digest=h.pauseDigests();h.control.open('capsule');
 h.control.handleAction('mission-capsule-download');assert.equal(digest.pending.length,1);
 await digest.release();assert.equal(digest.pending.length,1,'export now awaits verification of its generated capsule');
 h.dialog.close();h.select(h.second.task_id);h.control.open('capsule');await digest.release();h.control.refreshLanguage();
 assert.equal(h.blobs.length,0);assert.equal(h.downloads.length,0);assert.equal(h.notifications.length,0);
 assert.equal(h.dialog.innerHTML.includes('mission-result-id'),false);
});

test('mission UI rejects an oversized stored baseline before JSON parsing or rewriting storage',async t=>{
 const h=await harness(t),raw='[]'+' '.repeat(500001);h.setStored(raw);
 const originalParse=JSON.parse;let oversizedParses=0;
 JSON.parse=(value,...args)=>{if(typeof value==='string'&&value.length>500000)oversizedParses++;return originalParse(value,...args);};
 t.after(()=>{JSON.parse=originalParse;});
 h.control.open('drift');h.control.handleAction('mission-baseline-save');await flush();
 assert.equal(oversizedParses,0);assert.equal(h.getWrites(),0);assert.equal(h.getStored(),raw);
 assert.equal(h.notifications.at(-1)?.error,true);
});

test('mission UI escapes untrusted baseline prose and validation paths in HTML output',async t=>{
 const h=await harness(t),markup='<img src=x onerror=syntheticFailure()>',baseline=createBaseline({...h.first,title:markup}).baseline;
 h.setStored(JSON.stringify([baseline]));h.control.open('drift');
 assert.equal(h.dialog.innerHTML.includes(markup),false);assert.ok(h.dialog.innerHTML.includes('&lt;img src=x onerror=syntheticFailure()&gt;'));
 const invalid={...baseline,[markup]:true};h.setStored(JSON.stringify([invalid]));h.control.handleAction('mission-refresh');
 assert.equal(h.dialog.innerHTML.includes(markup),false);assert.ok(h.dialog.innerHTML.includes('&lt;img src=x onerror=syntheticFailure()&gt;'));
 assert.equal(h.getWrites(),0);
});

test('mission UI cooperating writers preserve both task baselines after a busy writer retries',async t=>{
 const h=await harness(t),peer=h.createControl();peer.select(h.second.task_id);
 h.control.open('drift');peer.control.open('drift');
 h.control.handleAction('mission-baseline-save');peer.control.handleAction('mission-baseline-save');
 await flush();await flush();
 assert.equal(h.getWrites(),1,'the unavailable exclusive lock must not write');
 const firstSnapshot=JSON.parse(h.getStored())[0];assert.equal(firstSnapshot.task.task_id,h.first.task_id);
 assert.equal(h.notifications.filter(row=>row.error).length,1);
 peer.control.handleAction('mission-baseline-save');await flush();await flush();
 const saved=JSON.parse(h.getStored());
 assert.equal(h.getWrites(),2);assert.deepEqual(saved.map(row=>row.task.task_id).sort(),[h.first.task_id,h.second.task_id].sort());
 assert.deepEqual(saved.find(row=>row.task.task_id===h.first.task_id),firstSnapshot);
 for(const call of h.locks.calls){assert.equal(call.name,'athenos.handoff.baselines.v1');assert.deepEqual(call.options,{mode:'exclusive',ifAvailable:true});}
});

test('mission UI refuses baseline writes without lock support or when the lock is busy',async t=>{
 const h=await harness(t);h.setStored('[]');h.control.open('drift');
 globalThis.navigator.locks=undefined;h.control.handleAction('mission-baseline-save');await flush();
 assert.equal(h.getWrites(),0);assert.equal(h.getStored(),'[]');assert.equal(h.notifications.at(-1)?.error,true);
 globalThis.navigator.locks=h.locks;h.locks.busy=true;h.control.handleAction('mission-baseline-save');await flush();
 assert.equal(h.getWrites(),0);assert.equal(h.getStored(),'[]');assert.equal(h.notifications.at(-1)?.error,true);
});

test('mission UI rejects a new baseline at quota without evicting any existing snapshot',async t=>{
 const h=await harness(t);
 const entries=Array.from({length:10},(_,i)=>createBaseline({...h.first,task_id:'BASELINE-'+i,title:'Synthetic saved '+i}).baseline);
 const raw=JSON.stringify(entries);h.setStored(raw);h.control.open('drift');
 h.control.handleAction('mission-baseline-save');await flush();
 assert.equal(h.getWrites(),0);assert.equal(h.getStored(),raw);assert.equal(h.notifications.at(-1)?.error,true);
 // Replacing an explicitly selected existing task is still permitted at quota.
 entries[0]=createBaseline({...h.first,title:'Earlier synthetic title'}).baseline;h.setStored(JSON.stringify(entries));
 h.control.handleAction('mission-baseline-save');await flush();
 const updated=JSON.parse(h.getStored());assert.equal(updated.length,10);assert.equal(h.getWrites(),1);
 assert.equal(updated.find(row=>row.task.task_id===h.first.task_id).task.title,h.first.title);
 for(const entry of entries.slice(1))assert.deepEqual(updated.find(row=>row.task.task_id===entry.task.task_id),entry);
});

test('mission UI rechecks task and dialog identity before a granted lock can write',async t=>{
 const h=await harness(t);h.setStored('[]');h.control.open('drift');
 h.control.handleAction('mission-baseline-save');h.dialog.close();h.select(h.second.task_id);h.control.open('drift');
 await flush();await flush();
 assert.equal(h.locks.calls.length,1);assert.equal(h.getWrites(),0);assert.equal(h.getStored(),'[]');assert.equal(h.notifications.length,0);
});

test('mission UI never resurrects a baseline removed from storage through an in-memory fallback',async t=>{
 const h=await harness(t);h.control.open('drift');h.control.handleAction('mission-baseline-save');await flush();
 assert.equal(h.getWrites(),1);assert.equal(JSON.parse(h.getStored())[0].task.task_id,h.first.task_id);
 h.setStored(null);h.control.handleAction('mission-refresh');
 assert.equal(h.getStored(),null);assert.equal(h.getWrites(),1);
 assert.ok(h.dialog.innerHTML.includes('class="mission-empty"'));assert.equal(h.dialog.innerHTML.includes('mission-drift-status'),false);
});

test('mission role cards and open-dialog headers follow all twelve languages without changing task data',async t=>{
 const previousLocale=getLocale(),h=await harness(t),before=structuredClone(h.state);
 t.after(()=>setLocale(previousLocale,{persist:false}));
 h.control.open('role','source');
 for(const {id:language} of LANGUAGES){
  setLocale(language,{persist:false});h.control.refreshLanguage();
  const expectedHeader=esc(formatTaskHeader(h.first.task_id,h.first.revision,language));
  assert.ok(h.dialog.innerHTML.includes(`class="eyebrow" data-no-i18n>${expectedHeader}</div>`),language+' refresh');
  for(const role of ['source','executor','guardian']){
   h.control.open('role',role);
   const roleHead=h.dialog.innerHTML.match(/<div class="mission-role-head">([\s\S]*?)<\/div><p class="mission-lead">/)?.[1];
   assert.ok(roleHead,language+'/'+role+' header exists');
   assert.ok(roleHead.includes(esc(translateText('SYNTHETIC',language))),language+'/'+role+' synthetic display label');
   assert.equal(roleHead.includes('>SYNTHETIC<'),false,language+'/'+role+' raw English label');
   const roleId=role==='source'?h.first.source_agent:role==='executor'?h.first.target_agent:h.first.review.reviewer_id||'guardian';
   assert.ok(roleHead.includes(`<code data-no-i18n>${esc(roleId)}</code>`),language+'/'+role+' technical identity is preserved');
  }
 }
 assert.deepEqual(h.state,before);assert.equal(h.getWrites(),0);assert.equal(h.downloads.length,0);
});
