import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createInitialState,sources} from '../dist/seed.mjs';
import {BLOCKED_ACTIONS} from '../dist/core.mjs';
import {PUBLIC_STORAGE_KEY,SCENARIO_NOW,publicDemoTimestamp,publicClockFloor,validatePublicWorkspace} from '../dist/public-demo.mjs';
import {createWorkspaceStore} from '../dist/workspace-store.mjs';
import {createIndexedDatabaseDouble} from './workspace-store-double.mjs';

const appSource=await readFile(new URL('../dist/app.mjs',import.meta.url),'utf8');
const handlers=[
  appSource.match(/^function workspaceExportPayload\(.*$/m)?.[0],
  appSource.match(/^function serializeWorkspace\(.*$/m)?.[0],
  appSource.match(/^function event\(.*$/m)?.[0],
  appSource.match(/^async function persist\([\s\S]*?(?=\nasync function change\()/m)?.[0],
  appSource.match(/^async function confirmImport\([\s\S]*?(?=\nfunction backupSnapshot\()/m)?.[0],
  appSource.match(/^function rebaseClock\(.*$/m)?.[0],
  appSource.match(/^function checkpointClock\(.*$/m)?.[0],
];
assert.ok(handlers.every(Boolean),'the actual asynchronous import and persistence handlers must be available');

// Actual UI handlers, validator and adapter; only IndexedDB scheduling/faults
// and visual surfaces are doubled. This does not replace real-browser QA.
async function prepare({state=createInitialState(),raw=JSON.stringify(state),expectedRaw=raw,recoveryRaw=null,
  backupReadFails=false,backup='previous recovery copy',readbackFails=false,abortAfterPut=false,holdCommit=false,clock=73}={}){
  const pendingImport=createInitialState();
  pendingImport.tasks[0].title='Imported synthetic task';pendingImport.demo_clock_seconds=900;
  assert.deepEqual(validatePublicWorkspace(pendingImport),{ok:true,errors:[]});
  const double=createIndexedDatabaseDouble();
  const store=createWorkspaceStore({indexedDB:double.indexedDB,validate:validatePublicWorkspace});
  const initial=await store.initialize({legacyRaw:expectedRaw,legacyBackupRaw:backup,seedRaw:JSON.stringify(createInitialState()),clock});
  if(raw!==expectedRaw)await store.commit({raw,expectedRevision:initial.snapshot.revision,clock});
  const baselinePuts=double.statistics.puts,messages=[],navigation=[],calls=[],legacyWrites=[];
  const smallDialog={open:true,close(){this.open=false;}},taskDialog={open:true,close(){this.open=false;}};
  let release,entered;
  const gate=new Promise(resolve=>{release=resolve;}),commitEntered=new Promise(resolve=>{entered=resolve;});
  const env={
    STORAGE_KEY:PUBLIC_STORAGE_KEY,state,expectedStoredRaw:expectedRaw,recoveryRaw,
    pendingImport,demoTickSeconds:clock,storageGood:recoveryRaw===null,loadError:'',
    storageSnapshot:structuredClone(initial.snapshot),storageBusy:false,storageUncertain:false,backupReadConfirmed:true,
    latestKnownRevision:initial.snapshot.revision,storageChannel:null,
    maxDemoTick:Math.floor((Date.parse('2030-12-31T23:59:59Z')-Date.parse(SCENARIO_NOW))/1000),
    publicClockFloor,publicDemoTimestamp,sources,BLOCKED_ACTIONS,TextEncoder,
    validateWorkspace:value=>validatePublicWorkspace(JSON.parse(JSON.stringify(value))),
    copy:value=>JSON.parse(JSON.stringify(value)),uid:prefix=>prefix+'-IMPORT-UI',
    workspaceStore:{
      read:()=>store.read(),
      async commit(options){
        calls.push(structuredClone(options));entered();
        if(holdCommit)await gate;
        if(backupReadFails)double.faults.failReadwriteGet=true;
        if(readbackFails)double.faults.failReadonlyGet=true;
        if(abortAfterPut)double.faults.abortAfterPut=true;
        return store.commit(options);
      },
    },
    localStorage:{getItem(){throw Error('Legacy storage must not be consulted after migration.');},setItem(...args){legacyWrites.push(args);}},
    toast:(message,error=false)=>messages.push({message,error}),
    storageLabel:()=>{},normalizeViewFilters:()=>{},renderNavigation:()=>{},render:()=>{},
    smallDialog,taskDialog,navigate:page=>navigation.push(page),
    search:'old search',filterStatus:'review',filterKnowledge:'unknown',onlyAttention:true,
    apiModelFilter:'old model',apiTaskFilter:'old task',apiPeriod:'old period',draft:{title:'old draft'},
  };
  env.now=()=>publicDemoTimestamp(env.demoTickSeconds);
  return {env,messages,navigation,calls,legacyWrites,smallDialog,taskDialog,pendingImport,commitEntered,release,
    current:()=>store.read(),puts:()=>double.statistics.puts-baselinePuts,
    run:code=>runInNewContext(handlers.join('\n')+'\n'+code,env,{timeout:1000}),
    confirm:()=>runInNewContext(handlers.join('\n')+'\nconfirmImport();',env,{timeout:1000})};
}

test('a stale import preserves the current workspace and backup through revision CAS',async()=>{
  const state=createInitialState(),expectedRaw=JSON.stringify(state),other=structuredClone(state);
  other.tasks[1].title='Saved by another tab';
  const raw=JSON.stringify(other),backup='\n'+JSON.stringify(createInitialState(),null,2)+'\n';
  const run=await prepare({state,expectedRaw,raw,backup}),pendingBefore=JSON.stringify(run.pendingImport),stateBefore=JSON.stringify(state);
  await run.confirm();const saved=await run.current();
  assert.equal(saved.raw,raw);assert.equal(saved.backupRaw,backup);assert.equal(saved.clock,73);assert.equal(saved.revision,2);
  assert.equal(run.puts(),0,'CAS conflict aborts before writing');
  assert.equal(run.env.pendingImport,run.pendingImport);assert.equal(JSON.stringify(run.pendingImport),pendingBefore);
  assert.equal(JSON.stringify(run.env.state),stateBefore);assert.equal(run.env.demoTickSeconds,73);
  assert.equal(run.smallDialog.open,true);assert.equal(run.taskDialog.open,true);assert.deepEqual(run.navigation,[]);
  assert.ok(run.messages.some(({message,error})=>error&&message.includes('Данные изменились в другой вкладке')));
});

test('a successful import atomically backs up exact text and saves a validated replacement',async()=>{
  const state=createInitialState(),raw='\n'+JSON.stringify(state,null,3)+'\n';
  const run=await prepare({state,raw}),pendingBefore=JSON.stringify(run.pendingImport);
  await run.confirm();const snapshot=await run.current(),saved=JSON.parse(snapshot.raw);
  assert.equal(snapshot.backupRaw,raw);assert.deepEqual(validatePublicWorkspace(saved),{ok:true,errors:[]});
  assert.equal(saved.tasks[0].title,'Imported synthetic task');
  assert.equal(saved.events.length,run.pendingImport.events.length+1);assert.equal(saved.events.at(-1).type,'import');
  assert.equal(JSON.stringify(run.pendingImport),pendingBefore);assert.equal(run.env.pendingImport,null);
  assert.equal(run.env.expectedStoredRaw,snapshot.raw);assert.equal(JSON.stringify(run.env.state),snapshot.raw);
  assert.equal(snapshot.clock,saved.demo_clock_seconds);assert.equal(run.env.storageSnapshot.revision,2);
  assert.equal(run.env.storageGood,true);assert.equal(run.env.storageBusy,false);
  assert.equal(run.smallDialog.open,false);assert.equal(run.taskDialog.open,false);assert.deepEqual(run.navigation,['tasks']);
  assert.equal(run.puts(),1);assert.deepEqual(run.legacyWrites,[]);
  assert.ok(run.messages.some(({message,error})=>!error&&message==='Импорт сохранён и проверен повторным чтением.'));
});

test('recovery import preserves malformed and existing zero-length source text',async()=>{
  for(const raw of [' \n {"unfinished_synthetic_workspace": [\n','']){
    const run=await prepare({raw,recoveryRaw:raw});await run.confirm();const snapshot=await run.current();
    assert.equal(snapshot.backupRaw,raw);assert.deepEqual(validatePublicWorkspace(JSON.parse(snapshot.raw)),{ok:true,errors:[]});
    assert.equal(run.env.recoveryRaw,null);assert.equal(run.env.pendingImport,null);assert.equal(run.env.storageGood,true);
    assert.deepEqual(run.navigation,['tasks']);assert.deepEqual(run.legacyWrites,[]);
  }
});

async function assertFailedImportPreserves(run,reason,{preflight=true}={}){
  const storedBefore=await run.current(),pendingBefore=JSON.stringify(run.pendingImport),stateBefore=JSON.stringify(run.env.state);
  await run.confirm();assert.deepEqual(await run.current(),storedBefore);assert.equal(run.puts(),0);assert.deepEqual(run.legacyWrites,[]);
  if(preflight)assert.equal(run.calls.length,0,'preflight rejection cannot enter storage');
  assert.equal(JSON.stringify(run.pendingImport),pendingBefore);assert.equal(run.env.pendingImport,run.pendingImport);
  assert.equal(JSON.stringify(run.env.state),stateBefore);assert.equal(run.env.demoTickSeconds,storedBefore.clock);
  assert.equal(run.smallDialog.open,true);assert.equal(run.taskDialog.open,true);assert.deepEqual(run.navigation,[]);
  assert.ok(run.messages.some(({message,error})=>error&&reason.test(message)));
}

test('the final import event cannot overflow the event limit and replace the old backup',async()=>{
  const run=await prepare(),sample=run.pendingImport.events[0];
  run.pendingImport.events=Array.from({length:5000},(_,i)=>({...sample,event_id:'LIMIT-'+i}));
  assert.deepEqual(validatePublicWorkspace(run.pendingImport),{ok:true,errors:[]});
  await assertFailedImportPreserves(run,/events/);
});

test('UTF-8 export size is preflighted before any backup write',async()=>{
  const run=await prepare(),sample=run.pendingImport.events[0];
  run.pendingImport.events=Array.from({length:60},(_,i)=>({...sample,event_id:'UTF8-'+i,summary:'Ж'}));
  let remaining=Math.floor((2_999_900-Buffer.byteLength(JSON.stringify(run.pendingImport)))/2);
  for(const entry of run.pendingImport.events){const count=Math.min(29999,remaining);entry.summary+='Ж'.repeat(count);remaining-=count;}
  assert.equal(remaining,0);assert.deepEqual(validatePublicWorkspace(run.pendingImport),{ok:true,errors:[]});
  assert.ok(Buffer.byteLength(JSON.stringify(run.pendingImport))<=3_000_000);assert.ok(JSON.stringify(run.pendingImport).length<2_000_000);
  await assertFailedImportPreserves(run,/3 МБ/);
});

test('an unreadable authority record stops import before replacing its backup',async()=>{
  await assertFailedImportPreserves(await prepare({backupReadFails:true}),/Транзакция хранилища/,{preflight:false});
});

test('a successful export remains inside the import file budget and schema',async()=>{
  const run=await prepare();await run.confirm();
  const exported=run.run('JSON.stringify(workspaceExportPayload(state),null,2);');
  assert.ok(Buffer.byteLength(exported)<=3_000_000);assert.deepEqual(validatePublicWorkspace(JSON.parse(exported)),{ok:true,errors:[]});
});

test('empty corrupt storage blocks ordinary saves until explicit recovery',async()=>{
  const run=await prepare({raw:'',recoveryRaw:''}),saved=await run.run('persist(copy(state),"should not save");');
  assert.equal(saved,false);assert.equal(run.puts(),0);assert.equal(run.calls.length,0);assert.equal((await run.current()).raw,'');
  assert.ok(run.messages.some(({message,error})=>error&&message.includes('Исходные локальные данные')));
});

test('dialogs, pending input and success stay unchanged while asynchronous commit is pending',async()=>{
  const run=await prepare({holdCommit:true}),previousState=JSON.stringify(run.env.state),completion=run.confirm();
  await run.commitEntered;
  assert.equal(run.env.storageBusy,true);assert.equal(run.smallDialog.open,true);assert.equal(run.taskDialog.open,true);
  assert.equal(run.env.pendingImport,run.pendingImport);assert.equal(JSON.stringify(run.env.state),previousState);
  assert.deepEqual(run.navigation,[]);assert.ok(!run.messages.some(({error})=>!error));assert.equal(run.puts(),0);
  run.release();await completion;
  assert.equal(run.env.storageBusy,false);assert.equal(run.smallDialog.open,false);assert.equal(run.env.pendingImport,null);
});

test('an abort after put success never closes import or claims a saved result',async()=>{
  const run=await prepare({abortAfterPut:true}),before=await run.current();
  await run.confirm();assert.deepEqual(await run.current(),before);
  assert.equal(run.env.storageGood,false);assert.equal(run.env.storageBusy,false);assert.equal(run.smallDialog.open,true);
  assert.equal(run.env.pendingImport,run.pendingImport);assert.deepEqual(run.navigation,[]);assert.ok(!run.messages.some(({error})=>!error));
});

test('readback uncertainty blocks repeat mutation and distinguishes committed data from UI state',async()=>{
  const run=await prepare({readbackFails:true}),before=JSON.stringify(run.env.state);
  await run.confirm();const saved=await run.current();
  assert.equal(saved.revision,2);assert.equal(JSON.parse(saved.raw).tasks[0].title,'Imported synthetic task');
  assert.equal(run.env.storageUncertain,true);assert.equal(run.env.storageGood,false);assert.equal(run.env.storageBusy,false);
  assert.equal(JSON.stringify(run.env.state),before);assert.equal(run.smallDialog.open,true);assert.equal(run.env.pendingImport,run.pendingImport);
  assert.deepEqual(run.navigation,[]);assert.ok(!run.messages.some(({error})=>!error));
  assert.ok(run.messages.some(({message})=>message.includes('Запись завершилась')));
  const calls=run.calls.length,puts=run.puts();await run.confirm();
  assert.equal(run.calls.length,calls);assert.equal(run.puts(),puts,'unknown readback cannot trigger a repeated mutation');
});

test('importing an older scenario never rolls the saved virtual clock backwards',async()=>{
  const run=await prepare({clock:5000});await run.confirm();const snapshot=await run.current();
  assert.equal(snapshot.clock,5000);assert.equal(JSON.parse(snapshot.raw).demo_clock_seconds,5000);assert.equal(run.env.storageGood,true);
});
