import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createInitialState} from '../dist/seed.mjs';
import {PUBLIC_STORAGE_KEY,SCENARIO_NOW,publicDemoTimestamp,publicClockFloor,validatePublicWorkspace} from '../dist/public-demo.mjs';

const appSource=await readFile(new URL('../dist/app.mjs',import.meta.url),'utf8');
const handlers=[
  appSource.match(/^function event\(.*$/m)?.[0],
  appSource.match(/^function persist\([\s\S]*?(?=\nfunction change\()/m)?.[0],
  appSource.match(/^function confirmImport\([\s\S]*?(?=\nfunction restoreBackup\()/m)?.[0],
  appSource.match(/^function rebaseClock\(.*$/m)?.[0],
  appSource.match(/^function checkpointClock\(.*$/m)?.[0],
];
assert.ok(handlers.every(Boolean),'the actual import and persistence handlers must be available');

// Run the actual handlers and schema validator. The controlled storage and dialog
// surfaces test preservation and read-back, not browser rendering or concurrent
// transactions between independent browser processes.
function prepare({state=createInitialState(),raw=JSON.stringify(state),expectedRaw=raw,recoveryRaw=null,backup='previous recovery copy'}={}){
  const pendingImport=createInitialState();
  pendingImport.tasks[0].title='Imported synthetic task';
  pendingImport.demo_clock_seconds=900;
  assert.deepEqual(validatePublicWorkspace(pendingImport),{ok:true,errors:[]});
  const storage=new Map([[PUBLIC_STORAGE_KEY,raw],[PUBLIC_STORAGE_KEY+'.backup',backup],[PUBLIC_STORAGE_KEY+'.clock','73']]);
  const writes=[],messages=[],navigation=[];
  const smallDialog={open:true,close(){this.open=false;}};
  const taskDialog={open:true,close(){this.open=false;}};
  const env={
    STORAGE_KEY:PUBLIC_STORAGE_KEY,state,expectedStoredRaw:expectedRaw,recoveryRaw,
    pendingImport,demoTickSeconds:73,storageGood:recoveryRaw===null,loadError:'',
    maxDemoTick:Math.floor((Date.parse('2030-12-31T23:59:59Z')-Date.parse(SCENARIO_NOW))/1000),
    publicClockFloor,
    // JSON-cross the VM boundary so the real validator sees its own Object
    // prototype; the app's plain-object check deliberately rejects foreign realms.
    validateWorkspace:value=>validatePublicWorkspace(JSON.parse(JSON.stringify(value))),
    copy:value=>JSON.parse(JSON.stringify(value)),
    uid:prefix=>prefix+'-IMPORT-UI',
    localStorage:{
      getItem:key=>storage.get(key)??null,
      setItem(key,value){writes.push([key,value]);storage.set(key,value);},
    },
    toast:(message,error=false)=>messages.push({message,error}),
    storageLabel:()=>{},normalizeViewFilters:()=>{},renderNavigation:()=>{},render:()=>{},
    smallDialog,taskDialog,navigate:page=>navigation.push(page),
    search:'old search',filterStatus:'review',filterKnowledge:'unknown',onlyAttention:true,
    apiModelFilter:'old model',apiTaskFilter:'old task',apiPeriod:'old period',draft:{title:'old draft'},
  };
  env.now=()=>publicDemoTimestamp(env.demoTickSeconds);
  return {env,storage,writes,messages,navigation,smallDialog,taskDialog,pendingImport,
    confirm:()=>runInNewContext(handlers.join('\n')+'\nconfirmImport();',env,{timeout:1000})};
}

test('a stale import preserves the current workspace and existing backup before any write',()=>{
  const state=createInitialState(),expectedRaw=JSON.stringify(state);
  const other=structuredClone(state);other.tasks[1].title='Saved by another tab';
  const raw=JSON.stringify(other),backup='\n'+JSON.stringify(createInitialState(),null,2)+'\n';
  const run=prepare({state,expectedRaw,raw,backup});
  const pendingBefore=JSON.stringify(run.pendingImport),stateBefore=JSON.stringify(state);
  run.confirm();
  assert.equal(run.storage.get(PUBLIC_STORAGE_KEY),raw,'another tab\'s workspace must remain exact');
  assert.ok(run.storage.get(PUBLIC_STORAGE_KEY+'.backup')===backup,'a failed import must not replace the only recovery copy');
  assert.equal(run.storage.get(PUBLIC_STORAGE_KEY+'.clock'),'73');
  assert.deepEqual(run.writes,[],'freshness must be checked before any storage write');
  assert.equal(run.env.pendingImport,run.pendingImport,'the prepared import stays available');
  assert.equal(JSON.stringify(run.pendingImport),pendingBefore);
  assert.equal(JSON.stringify(run.env.state),stateBefore);
  assert.equal(run.env.demoTickSeconds,73);
  assert.equal(run.smallDialog.open,true);
  assert.equal(run.taskDialog.open,true);
  assert.deepEqual(run.navigation,[]);
  assert.ok(run.messages.some(({message,error})=>error&&message.includes('Данные изменились в другой вкладке')));
});

test('a successful import backs up the exact stored bytes and saves a validated replacement',()=>{
  const state=createInitialState(),raw='\n'+JSON.stringify(state,null,3)+'\n';
  const run=prepare({state,raw}),pendingBefore=JSON.stringify(run.pendingImport);
  run.confirm();
  assert.ok(run.storage.get(PUBLIC_STORAGE_KEY+'.backup')===raw,'formatting in the stored source must survive backup');
  const saved=JSON.parse(run.storage.get(PUBLIC_STORAGE_KEY));
  assert.deepEqual(validatePublicWorkspace(saved),{ok:true,errors:[]});
  assert.equal(saved.tasks[0].title,'Imported synthetic task');
  assert.equal(saved.events.length,run.pendingImport.events.length+1);
  assert.equal(saved.events.at(-1).type,'import');
  assert.equal(JSON.stringify(run.pendingImport),pendingBefore,'the pending input is copied, not mutated');
  assert.equal(run.env.pendingImport,null);
  assert.equal(run.env.expectedStoredRaw,run.storage.get(PUBLIC_STORAGE_KEY));
  assert.equal(JSON.stringify(run.env.state),run.storage.get(PUBLIC_STORAGE_KEY));
  assert.equal(run.storage.get(PUBLIC_STORAGE_KEY+'.clock'),String(saved.demo_clock_seconds));
  assert.equal(run.env.storageGood,true);
  assert.equal(run.smallDialog.open,false);
  assert.equal(run.taskDialog.open,false);
  assert.deepEqual(run.navigation,['tasks']);
  assert.ok(run.messages.some(({message,error})=>!error&&message==='Импорт сохранён и проверен повторным чтением.'));
});

test('recovery import preserves the exact malformed source before replacing it',()=>{
  const raw=' \n {"unfinished_synthetic_workspace": [\n';
  const run=prepare({raw,recoveryRaw:raw});
  run.confirm();
  assert.equal(run.storage.get(PUBLIC_STORAGE_KEY+'.backup'),raw,'malformed recovery data must not be reserialized or replaced by the demo');
  const saved=JSON.parse(run.storage.get(PUBLIC_STORAGE_KEY));
  assert.deepEqual(validatePublicWorkspace(saved),{ok:true,errors:[]});
  assert.equal(saved.tasks[0].title,'Imported synthetic task');
  assert.equal(run.env.recoveryRaw,null);
  assert.equal(run.env.pendingImport,null);
  assert.equal(run.env.storageGood,true);
  assert.deepEqual(run.navigation,['tasks']);
});
