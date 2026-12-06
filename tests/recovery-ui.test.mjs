import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createInitialState} from '../dist/seed.mjs';
import {PUBLIC_STORAGE_KEY,SCENARIO_NOW,validatePublicWorkspace} from '../dist/public-demo.mjs';
import {createWorkspaceStore} from '../dist/workspace-store.mjs';
import {createIndexedDatabaseDouble} from './workspace-store-double.mjs';

const source=await readFile(new URL('../dist/app.mjs',import.meta.url),'utf8');
const initialization=source.match(/^async function initializeWorkspace\(\)[\s\S]*?(?=\nawait initializeWorkspace\(\);)/m)?.[0];
const handlers=['backupSnapshot','refreshBackupSnapshot','restoreBackup','exportBackupRaw','exportRecoveryRaw']
  .map(name=>source.match(new RegExp('^(?:async )?function '+name+'\\(.*$','m'))?.[0]);
assert.ok(initialization&&handlers.every(Boolean),'test the actual asynchronous storage bootstrap and download handlers');
const validateWorkspace=value=>validatePublicWorkspace(JSON.parse(JSON.stringify(value)));
const clone=value=>JSON.parse(JSON.stringify(value));

async function bootstrap({legacyRaw=null,legacyBackupRaw=null,canonicalRaw,denyKey='',denyIndexedDB=false,readbackFails=false,corruptCanonical=false}={}){
  const double=createIndexedDatabaseDouble(),store=createWorkspaceStore({indexedDB:double.indexedDB,validate:validatePublicWorkspace});
  if(canonicalRaw!==undefined)await store.initialize({legacyRaw:canonicalRaw,legacyBackupRaw,seedRaw:JSON.stringify(createInitialState())});
  if(corruptCanonical)double.databases.values().next().value.record.revision='damaged metadata';
  if(denyIndexedDB)double.faults.failReadonlyGet=true;
  const legacy=new Map([[PUBLIC_STORAGE_KEY,legacyRaw],[PUBLIC_STORAGE_KEY+'.backup',legacyBackupRaw],[PUBLIC_STORAGE_KEY+'.clock','73']]);
  const writes=[],reads=[],downloads=[],messages=[];
  const env={
    STORAGE_KEY:PUBLIC_STORAGE_KEY,createInitialState,validateWorkspace,state:createInitialState(),
    storageGood:false,loadError:'',expectedStoredRaw:null,recoveryRaw:null,storageSnapshot:null,
    storageBusy:false,storageUncertain:false,latestKnownRevision:null,backupReadConfirmed:false,
    maxDemoTick:Math.floor((Date.parse('2030-12-31T23:59:59Z')-Date.parse(SCENARIO_NOW))/1000),
    workspaceStore:{
      read:()=>store.read(),
      initialize:options=>{if(readbackFails)double.faults.failReadonlyGet=true;return store.initialize(options);},
    },
    localStorage:{
      getItem:key=>{reads.push(key);if(denyKey==='all'||key===denyKey)throw Error('Synthetic legacy read denied');return legacy.get(key)??null;},
      setItem:(...args)=>writes.push(args),
    },
    download:(...args)=>downloads.push(args),toast:(...args)=>messages.push(args),
  };
  return {env,writes,reads,downloads,messages,store,double,
    run:code=>runInNewContext([initialization,...handlers].join('\n')+'\n'+code,env,{timeout:1000}),
    initialize:()=>runInNewContext(initialization+'\ninitializeWorkspace();',env,{timeout:1000})};
}

test('existing empty or malformed legacy storage is preserved and exposed as recovery text',async()=>{
  for(const raw of ['', ' \n{"unfinished": [', '<script>synthetic sample</script>']){
    const run=await bootstrap({legacyRaw:raw,legacyBackupRaw:'prior backup'});await run.initialize();
    assert.deepEqual(run.writes,[]);assert.equal(run.env.storageGood,false);assert.ok(run.env.loadError);
    assert.equal(run.env.expectedStoredRaw,raw);assert.equal(run.env.recoveryRaw,raw);
    assert.equal(validateWorkspace(run.env.state).ok,true,'fallback demonstration stays in memory');
    assert.equal((await run.store.read()).raw,raw);assert.equal((await run.store.read()).backupRaw,'prior backup');
  }
});

test('only absent canonical and legacy records initialize and confirm the demo seed',async()=>{
  const run=await bootstrap();await run.initialize();const actual=await run.store.read();
  assert.deepEqual(run.writes,[],'migration never writes legacy keys');
  assert.equal(run.env.storageGood,true);assert.equal(run.env.recoveryRaw,null);
  assert.equal(validatePublicWorkspace(JSON.parse(actual.raw)).ok,true);
  assert.equal(actual.origin,'seed');assert.equal(actual.clock,73);assert.equal(run.env.storageSnapshot.revision,1);
});

test('an existing IndexedDB authority opens without consulting unavailable legacy storage',async()=>{
  const current=createInitialState();current.tasks[0].title='Authoritative synthetic record';
  const canonicalRaw=JSON.stringify(current),run=await bootstrap({canonicalRaw,denyKey:'all'});
  await run.initialize();assert.deepEqual(run.reads,[]);assert.deepEqual(run.writes,[]);
  assert.equal(run.env.storageGood,true);assert.equal(run.env.expectedStoredRaw,canonicalRaw);
  assert.equal(run.env.state.tasks[0].title,'Authoritative synthetic record');
});

test('denied legacy backup read blocks migration and retains exportable source without inventing seed storage',async()=>{
  const legacyRaw='\n'+JSON.stringify(createInitialState(),null,2)+'\n';
  const run=await bootstrap({legacyRaw,legacyBackupRaw:'unreadable backup',denyKey:PUBLIC_STORAGE_KEY+'.backup'});
  await run.initialize();assert.equal(await run.store.read(),null);assert.deepEqual(run.writes,[]);
  assert.equal(run.env.storageGood,false);assert.equal(run.env.expectedStoredRaw,legacyRaw);
  assert.equal(run.env.state.tasks[0].title,createInitialState().tasks[0].title);
  assert.equal(run.run('backupSnapshot().status;'),'unavailable','unreadable backup is not a missing backup');
  await run.run('exportBackupRaw();');assert.deepEqual(run.downloads,[]);
  assert.ok(run.messages.some(([,error])=>error===true));
});

test('IndexedDB read failure leaves a readable legacy source exportable but unconfirmed',async()=>{
  const legacyRaw=JSON.stringify(createInitialState()),run=await bootstrap({legacyRaw,denyIndexedDB:true});
  await run.initialize();assert.equal(run.env.storageGood,false);assert.equal(run.env.expectedStoredRaw,legacyRaw);
  assert.equal(validateWorkspace(run.env.state).ok,true);assert.equal(run.env.storageSnapshot.revision,null);
  assert.equal(await run.store.read(),null);assert.deepEqual(run.writes,[]);
});

test('uncertain initial readback never claims a confirmed migration or retries creation',async()=>{
  const run=await bootstrap({readbackFails:true});await run.initialize();
  assert.equal(run.env.storageGood,false);assert.equal(run.env.storageUncertain,true);
  assert.equal(run.double.statistics.puts,1);assert.equal((await run.store.read()).revision,1);
  assert.deepEqual(run.writes,[]);assert.ok(run.env.loadError.includes('контрольное чтение'));
});

test('corrupt canonical metadata never reseeds the database or confirms an older legacy fallback',async()=>{
  const canonical=createInitialState();canonical.tasks[0].title='Canonical task still preserved';
  const canonicalRaw=JSON.stringify(canonical),legacyRaw=JSON.stringify(createInitialState());
  const run=await bootstrap({canonicalRaw,legacyRaw,corruptCanonical:true});
  const before=structuredClone(run.double.databases.values().next().value.record),puts=run.double.statistics.puts;
  await run.initialize();
  assert.equal(run.env.storageGood,false);assert.equal(run.env.storageSnapshot.revision,null);
  assert.ok(run.env.loadError.includes('повреждены'));assert.deepEqual(run.writes,[]);
  assert.equal(run.double.statistics.puts,puts);assert.deepEqual(run.double.databases.values().next().value.record,before);
});

async function prepareDownload(raw){
  const double=createIndexedDatabaseDouble(),store=createWorkspaceStore({indexedDB:double.indexedDB,validate:validatePublicWorkspace});
  const initialized=await store.initialize({seedRaw:JSON.stringify(createInitialState()),legacyBackupRaw:raw});
  const downloads=[],messages=[],writes=[];
  const env={STORAGE_KEY:PUBLIC_STORAGE_KEY,recoveryRaw:raw,validateWorkspace,storageSnapshot:initialized.snapshot,backupReadConfirmed:true,
    workspaceStore:{read:()=>store.read()},
    localStorage:{getItem(){throw Error('Legacy read after migration');},setItem:(...args)=>writes.push(args)},
    download:(...args)=>downloads.push(args),toast:(...args)=>messages.push(args)};
  return {env,downloads,messages,writes,store,run:code=>runInNewContext(handlers.join('\n')+'\n'+code,env,{timeout:1000})};
}

test('raw backup and recovery downloads preserve stored text without parsing or writing',async()=>{
  for(const raw of ['', ' \n{"unfinished": [', '<script>synthetic sample</script>', 'Синтетический текст · 中文 · 😀\n']){
    const run=await prepareDownload(raw);run.env.validateWorkspace=()=>{throw Error('raw export must not parse');};
    await run.run('exportBackupRaw();');await run.run('exportRecoveryRaw();');
    assert.deepEqual(run.downloads,[['AthenOS-Handoff-Lab-backup-raw.txt',raw,'text/plain;charset=utf-8'],['AthenOS-Handoff-Recovery.txt',raw,'text/plain;charset=utf-8']]);
    assert.deepEqual(run.writes,[]);assert.deepEqual(run.messages,[]);
  }
});

test('validated JSON backup download preserves its stored formatting',async()=>{
  const raw='\n'+JSON.stringify(createInitialState(),null,3)+'\n',run=await prepareDownload(raw);
  await run.run('restoreBackup();');
  assert.deepEqual(run.downloads,[['AthenOS-Handoff-Lab-backup.json',raw]]);assert.deepEqual(run.writes,[]);
});

test('invalid backups offer raw recovery without claiming a valid JSON export',async()=>{
  for(const raw of ['', '{broken']){
    const run=await prepareDownload(raw);await run.run('restoreBackup();');assert.deepEqual(run.downloads,[]);
    assert.ok(run.messages.some(([message,error])=>error&&message.includes('Скачайте исходный текст')));
    await run.run('exportBackupRaw();');assert.equal(run.downloads[0][1],raw);
  }
});

test('missing or unreadable canonical backup never creates a misleading download',async()=>{
  const missing=await prepareDownload(null);await missing.run('restoreBackup();');await missing.run('exportBackupRaw();');missing.run('exportRecoveryRaw();');
  assert.deepEqual(missing.downloads,[]);assert.deepEqual(missing.writes,[]);
  const denied=await prepareDownload('sample');denied.env.workspaceStore.read=async()=>{throw Error('denied');};
  await denied.run('restoreBackup();');await denied.run('exportBackupRaw();');assert.deepEqual(denied.downloads,[]);assert.deepEqual(denied.writes,[]);
  assert.ok(denied.messages.every(([,error])=>error===true));
});

test('backup download rereads the authority instead of exporting a stale cached backup',async()=>{
  const old='\n'+JSON.stringify(createInitialState(),null,2)+'\n',run=await prepareDownload(old);
  const original=await run.store.read(),next=clone(JSON.parse(original.raw));next.tasks[0].title='Updated synthetic workspace';
  await run.store.commit({raw:JSON.stringify(next),expectedRevision:original.revision,backup:'current'});
  assert.equal(run.env.storageSnapshot.backupRaw,old,'the displayed snapshot is deliberately stale');
  await run.run('exportBackupRaw();');assert.equal(run.downloads[0][1],original.raw);
});
