import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceStore} from '../dist/workspace-store.mjs';

import {createIndexedDatabaseDouble} from './workspace-store-double.mjs';

const valid = value => ({ok:value?.synthetic === true && typeof value.title === 'string', errors:['Expected a synthetic title.']});
const raw = title => JSON.stringify({synthetic:true, title});


function setup(options = {}) {
  const double = createIndexedDatabaseDouble();
  const store = createWorkspaceStore({indexedDB:double.indexedDB, validate:valid, ...options});
  return {...double, store};
}

test('absent storage is distinct from an existing empty workspace and backup', async () => {
  const {store} = setup();
  assert.equal(await store.read(), null);
  const receipt = await store.initialize({legacyRaw:'', legacyBackupRaw:'', seedRaw:raw('seed')});
  assert.equal(receipt.status, 'confirmed');
  assert.equal(receipt.created, true);
  assert.equal(receipt.snapshot.raw, '');
  assert.equal(receipt.snapshot.backupRaw, '');
  assert.equal(receipt.snapshot.valid, false);
  assert.equal(receipt.snapshot.recoveryRaw, '');
  assert.equal(receipt.snapshot.revision, 1);
});

test('migration preserves the exact formatted workspace, malformed backup, and virtual clock', async () => {
  const {store} = setup();
  const legacyRaw = '\n ' + JSON.stringify({synthetic:true, title:'中文 · 😀'}, null, 3) + '\n';
  const legacyBackupRaw = ' \n{"unfinished_synthetic_workspace": [';
  const receipt = await store.initialize({legacyRaw, legacyBackupRaw, seedRaw:raw('unused seed'), clock:73});
  assert.equal(receipt.status, 'confirmed');
  assert.equal(receipt.snapshot.raw, legacyRaw);
  assert.equal(receipt.snapshot.backupRaw, legacyBackupRaw);
  assert.equal(receipt.snapshot.clock, 73);
  assert.equal(receipt.snapshot.origin, 'legacy');
  assert.equal(receipt.snapshot.valid, true);
});

test('existing authority wins over stale legacy inputs without writing again', async () => {
  const {store, statistics} = setup();
  await store.initialize({seedRaw:raw('canonical')});
  const puts = statistics.puts;
  const again = await store.initialize({legacyRaw:{wrong:'type'}, legacyBackupRaw:123, seedRaw:'invalid', clock:-5});
  assert.equal(again.created, false);
  assert.equal(again.snapshot.raw, raw('canonical'));
  assert.equal(statistics.puts, puts);
});

test('concurrent first opens choose one authority without overwriting the first migration', async () => {
  const {store, indexedDB} = setup();
  const other = createWorkspaceStore({indexedDB, validate:valid});
  const receipts = await Promise.all([
    store.initialize({legacyRaw:raw('tab A'), seedRaw:raw('seed A')}),
    other.initialize({legacyRaw:raw('tab B'), seedRaw:raw('seed B')}),
  ]);
  assert.equal(receipts.filter(item => item.created).length, 1);
  assert.equal(receipts[0].snapshot.raw, receipts[1].snapshot.raw);
  assert.equal((await store.read()).revision, 1);
});

test('new saves atomically include raw state, previous exact backup, revision and clock', async () => {
  const {store} = setup();
  const before = '\n' + raw('before') + '\n';
  await store.initialize({legacyRaw:before, legacyBackupRaw:'old backup', clock:5});
  const receipt = await store.commit({raw:raw('after'), expectedRevision:1, backup:'current', clock:9});
  assert.equal(receipt.status, 'confirmed');
  assert.equal(receipt.snapshot.raw, raw('after'));
  assert.equal(receipt.snapshot.backupRaw, before);
  assert.equal(receipt.snapshot.revision, 2);
  assert.equal(receipt.snapshot.clock, 9);
});

test('ordinary edits preserve the existing recovery copy', async () => {
  const {store} = setup();
  await store.initialize({seedRaw:raw('before'), legacyBackupRaw:'exact backup'});
  const receipt = await store.commit({raw:raw('ordinary edit'), expectedRevision:1});
  assert.equal(receipt.snapshot.backupRaw, 'exact backup');
});

test('quota failure leaves all persisted fields at the previous complete revision', async () => {
  const {store, faults} = setup();
  await store.initialize({seedRaw:raw('before'), legacyBackupRaw:'recover me', clock:8});
  const before = await store.read();
  faults.failPut = true;
  await assert.rejects(store.commit({raw:raw('after'), expectedRevision:1, backup:'current', clock:9}), {code:'STORAGE_TRANSACTION_FAILED'});
  assert.deepEqual(await store.read(), before);
});

test('abort after request success rolls back the state, backup and revision together', async () => {
  const {store, faults} = setup();
  await store.initialize({seedRaw:raw('before'), legacyBackupRaw:'usable backup', clock:4});
  const before = await store.read(); faults.abortAfterPut = true;
  await assert.rejects(store.commit({raw:raw('after'), expectedRevision:1, backup:'current', clock:7}));
  assert.deepEqual(await store.read(), before);
});

test('failed first migration leaves no replacement seed and permits exact migration later', async () => {
  const {store, faults} = setup();
  const legacyRaw = ' \n{broken', legacyBackupRaw = '';
  faults.abortAfterPut = true;
  await assert.rejects(store.initialize({legacyRaw, legacyBackupRaw, seedRaw:raw('seed')}));
  assert.equal(await store.read(), null);
  const receipt = await store.initialize({legacyRaw, legacyBackupRaw, seedRaw:raw('seed')});
  assert.equal(receipt.snapshot.raw, legacyRaw); assert.equal(receipt.snapshot.backupRaw, legacyBackupRaw);
});

test('failed control read reports committed_unverified and a later read proves the existing result', async () => {
  const {store, faults, statistics} = setup();
  await store.initialize({seedRaw:raw('before')});
  const puts = statistics.puts; faults.failReadonlyGet = true;
  const receipt = await store.commit({raw:raw('saved once'), expectedRevision:1, backup:'current', clock:2});
  assert.equal(receipt.status, 'committed_unverified');
  assert.equal(receipt.committedRevision, 2);
  assert.equal(receipt.error.code, 'STORAGE_READBACK_FAILED');
  assert.equal(receipt.snapshot, null);
  const actual = await store.read();
  assert.equal(actual.raw, raw('saved once')); assert.equal(actual.revision, 2);
  assert.equal(statistics.puts, puts + 1, 'read-back failure must never trigger a second mutation');
});

test('initial migration also distinguishes a committed transaction from failed readback', async () => {
  const {store, faults} = setup(); faults.failReadonlyGet = true;
  const receipt = await store.initialize({seedRaw:raw('seed')});
  assert.equal(receipt.status, 'committed_unverified');
  assert.equal(receipt.created, true);
  assert.equal((await store.read()).raw, raw('seed'));
});

test('two tabs with the same expected revision cannot overwrite each other', async () => {
  const {store, indexedDB} = setup();
  await store.initialize({seedRaw:raw('before'), legacyBackupRaw:'backup'});
  const other = createWorkspaceStore({indexedDB, validate:valid});
  const outcomes = await Promise.allSettled([
    store.commit({raw:raw('tab A'), expectedRevision:1, clock:1}),
    other.commit({raw:raw('tab B'), expectedRevision:1, clock:1}),
  ]);
  assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(item => item.status === 'rejected').reason.code, 'STORAGE_CONFLICT');
  const saved = await store.read();
  assert.equal(saved.revision, 2); assert.equal(saved.backupRaw, 'backup');
  assert.ok([raw('tab A'), raw('tab B')].includes(saved.raw));
});

test('invalid new data and a stale writer do not replace the recovery copy', async () => {
  const {store, statistics} = setup();
  await store.initialize({seedRaw:raw('before'), legacyBackupRaw:'recover me'});
  const before = await store.read(), puts = statistics.puts;
  await assert.rejects(store.commit({raw:'', expectedRevision:1, backup:'current'}), {code:'STORAGE_INVALID_WORKSPACE'});
  await assert.rejects(store.commit({raw:raw('stale'), expectedRevision:9, backup:'current'}), {code:'STORAGE_CONFLICT'});
  assert.deepEqual(await store.read(), before); assert.equal(statistics.puts, puts);
});

test('malformed current data requires explicit recovery which preserves its original text', async () => {
  const {store} = setup(); const damaged = ' \n{"unfinished": [';
  await store.initialize({legacyRaw:damaged, legacyBackupRaw:'previous backup'});
  await assert.rejects(store.commit({raw:raw('recovered'), expectedRevision:1}), {code:'STORAGE_RECOVERY_REQUIRED'});
  await assert.rejects(store.commit({raw:raw('recovered'), expectedRevision:1, recovery:true}), {code:'STORAGE_RECOVERY_BACKUP_REQUIRED'});
  const receipt = await store.commit({raw:raw('recovered'), expectedRevision:1, recovery:true, backup:'current'});
  assert.equal(receipt.snapshot.raw, raw('recovered'));
  assert.equal(receipt.snapshot.backupRaw, damaged);
  assert.equal(receipt.snapshot.recoveryRaw, null);
  assert.equal(receipt.snapshot.valid, true);
});

test('UTF-8 overflow and clock regression are rejected without any write', async () => {
  const {store, statistics} = setup({maxBytes:100});
  await store.initialize({seedRaw:raw('before'), clock:10}); const puts = statistics.puts;
  await assert.rejects(store.commit({raw:raw('😀'.repeat(30)), expectedRevision:1}), {code:'STORAGE_SIZE'});
  await assert.rejects(store.commit({raw:raw('after'), expectedRevision:1, clock:9}), {code:'STORAGE_CLOCK'});
  assert.equal(statistics.puts, puts); assert.equal((await store.read()).clock, 10);
});

test('IndexedDB unavailable or denied fails closed and never creates an in-memory success', async () => {
  const absent = createWorkspaceStore({indexedDB:null, validate:valid});
  await assert.rejects(absent.initialize({seedRaw:raw('seed')}), {code:'STORAGE_UNAVAILABLE'});
  const {store, faults, statistics} = setup(); faults.failOpen = true;
  await assert.rejects(store.initialize({seedRaw:raw('seed')}), {code:'STORAGE_OPEN_FAILED'});
  assert.equal(statistics.puts, 0);
});

test('closing a store makes later actions fail without changing the saved record', async () => {
  const {store, indexedDB} = setup();
  await store.initialize({seedRaw:raw('before')}); store.close();
  await assert.rejects(store.commit({raw:raw('after'), expectedRevision:1}), {code:'STORAGE_CLOSED'});
  assert.equal((await createWorkspaceStore({indexedDB, validate:valid}).read()).raw, raw('before'));
});

test('corrupt envelope metadata fails closed without reseeding or replacing recoverable text', async () => {
  const {store, databases, statistics} = setup();
  await store.initialize({seedRaw:raw('canonical'), legacyBackupRaw:'canonical backup'});
  const database = databases.values().next().value;
  database.record.revision = 'damaged metadata';
  const before = structuredClone(database.record), puts = statistics.puts;
  await assert.rejects(store.read(), {code:'STORAGE_CORRUPT'});
  await assert.rejects(store.initialize({seedRaw:raw('replacement seed')}), {code:'STORAGE_CORRUPT'});
  await assert.rejects(store.commit({raw:raw('new data'), expectedRevision:1}), {code:'STORAGE_CORRUPT'});
  assert.deepEqual(database.record, before); assert.equal(statistics.puts, puts);
});
