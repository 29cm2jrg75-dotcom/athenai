import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInitialState } from '../dist/seed.mjs';
import { PUBLIC_DATA_FILES, PUBLIC_TABLES, buildPublicDataset, csvCell, exportPublicData, publicDataFiles, tableCsv, validatePublicDataset } from '../scripts/export-public-data.mjs';
import { auditPublicEntries, preparePublicRepository } from '../scripts/prepare-public-repository.mjs';
import { collectPublicSourceFiles } from '../scripts/package-source.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hash = value => createHash('sha256').update(value).digest('hex');
async function temporary(t) { const directory = await mkdtemp(join(tmpdir(), 'halab-distribution-test-')); t.after(() => rm(directory, { recursive: true, force: true })); return directory; }

// Small independent RFC 4180 reader for the quoted cells emitted by this exporter.
function parseCsv(input) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') { cell += '"'; index++; }
      else quoted = !quoted;
    } else if (character === ',' && !quoted) { row.push(cell); cell = ''; }
    else if (character === '\r' && input[index + 1] === '\n' && !quoted) { row.push(cell); rows.push(row); row = []; cell = ''; index++; }
    else cell += character;
  }
  assert.equal(quoted, false); assert.deepEqual(row, []); assert.equal(cell, '');
  return rows;
}

test('public dataset is deterministic, lossless and explicit about synthetic and unknown states', () => {
  const dataset = buildPublicDataset();
  assert.deepEqual(dataset, buildPublicDataset());
  assert.deepEqual(dataset.workspace, createInitialState());
  assert.equal(dataset.tables.tasks.length, 8);
  assert.deepEqual(new Set(dataset.tables.knowledge.map(row => row.knowledge)), new Set(['confirmed','unknown','tentative']));
  assert.equal(dataset.tables.handoffs.length, 0);
  assert.equal(dataset.workspace.handoffs.length, 0);
  assert.deepEqual(dataset.tables.handoff_examples.map(row => row.actual), ['accepted','duplicate','blocked','accepted']);
  assert.ok(dataset.tables.handoff_examples.every(row => row.matches_expected && !row.part_of_workspace_history));
  assert.ok(dataset.tables.reviews.every(row => row.real_identity === 'unknown' && row.real_independence === 'unknown'));
  assert.ok(dataset.tables.test_cases.some(row => row.category === 'positive'));
  assert.ok(dataset.tables.test_cases.some(row => row.category === 'negative'));
  assert.ok(dataset.tables.test_cases.every(row => row.pass && row.external_guardian_status === 'unknown'));
  for (const table of ['projects','releases']) for (const row of dataset.tables[table]) for (const field of ['deployment_status','indexing_status','github_status','airtable_status','external_guardian_status']) assert.equal(row[field], 'unknown');
});

test('dataset validation rejects invented remote confirmation, broken relations and private operational records', () => {
  for (const alter of [
    dataset => { dataset.tables.projects[0].github_status = 'confirmed'; },
    dataset => { dataset.tables.tasks[0].synthetic = false; },
    dataset => { dataset.tables.tasks[0].knowledge = 'probably'; },
    dataset => { dataset.tables.evidence[0].task_id = 'MISSING'; },
    dataset => { dataset.tables.tasks.push({ ...dataset.tables.tasks[0] }); },
    dataset => { dataset.tables.releases[0].private_account_id = 'example'; },
  ]) { const dataset = buildPublicDataset(); alter(dataset); assert.throws(() => validatePublicDataset(dataset)); }
});

test('CSV formula prefixes and Unicode/control variants remain text without changing canonical JSON', () => {
  const dangerous = ['=1+1','+1+1','-1+1','@SUM(1,1)','  =1+1','\t=1+1','\r=1+1','\n=1+1','\uFEFF=1+1','\u200B=1+1','＝1+1','＋1+1','－1+1','＠SUM(1,1)',"'=1+1",'"=1+1'];
  for (const value of dangerous) {
    const decoded = parseCsv(csvCell(value) + '\r\n')[0][0];
    assert.ok(decoded.startsWith('text:'), JSON.stringify(value));
    assert.ok(!/^[\s\p{Cc}\p{Cf}'"]*[=+\-@]/u.test(decoded.normalize('NFKC')));
    assert.equal(JSON.parse(JSON.stringify(value)), value);
  }
  for (const value of ['HND-001','Обычный текст','A = B','2030-01-15',12,true]) assert.equal(parseCsv(csvCell(value) + '\r\n')[0][0], String(value));
  assert.equal(parseCsv(csvCell('A\u0000B') + '\r\n')[0][0], 'A\\u0000B');
});

test('CSV separators, quotes and line breaks cannot create extra cells', () => {
  const table = { columns: [{name:'id'}, {name:'text'}] };
  const value = 'A",=1+1\r\n";=2+2';
  const rows = parseCsv(tableCsv(table, [{id:'SAFE',text:value}]));
  assert.deepEqual(rows, [['id','text'],['SAFE',value]]);
});

test('all CSVs match schema, row counts and manifest digests', () => {
  const bundle = buildPublicDataset(), files = publicDataFiles(bundle), manifest = JSON.parse(files['manifest.json']);
  assert.deepEqual(Object.keys(files).sort(), [...PUBLIC_DATA_FILES].sort());
  for (const table of PUBLIC_TABLES) {
    const rows = parseCsv(files[table.name + '.csv']);
    assert.deepEqual(rows[0], table.columns.map(column => column.name));
    assert.equal(rows.length - 1, bundle.tables[table.name].length);
    assert.ok(rows.every(row => row.length === table.columns.length));
  }
  for (const file of manifest.files) { assert.equal(file.sha256, hash(files[file.name])); assert.equal(file.bytes, Buffer.byteLength(files[file.name])); }
  assert.equal(manifest.airtable_publication_performed, false);
  assert.equal(manifest.github_publication_performed, false);
  assert.equal(manifest.network_performed, false);
  assert.equal(manifest.remote_status, 'unknown');
  const schema = JSON.parse(files['airtable-schema.json']);
  assert.equal(schema.remote_base_id, null); assert.equal(schema.remote_share_url, null);
});

test('data files are written and read back; unrelated files and output symlinks stop regeneration', async t => {
  const directory = await temporary(t), output = join(directory, 'data');
  const result = await exportPublicData({ output });
  assert.equal(result.readback_confirmed, true);
  assert.equal(result.files, PUBLIC_DATA_FILES.length);
  const expected = publicDataFiles();
  for (const name of PUBLIC_DATA_FILES) assert.equal(await readFile(join(output, name), 'utf8'), expected[name]);
  await writeFile(join(output, 'unrelated.txt'), 'preserve');
  await assert.rejects(exportPublicData({ output }), /unrelated/);
  assert.equal(await readFile(join(output, 'unrelated.txt'), 'utf8'), 'preserve');
  await rm(join(output, 'unrelated.txt'));
  await rm(join(output, 'tasks.csv'));
  await writeFile(join(directory, 'private.txt'), 'preserve');
  await symlink('../private.txt', join(output, 'tasks.csv'));
  await assert.rejects(exportPublicData({ output }), /Unsafe/);
  assert.equal(await readFile(join(directory, 'private.txt'), 'utf8'), 'preserve');
});

test('public snapshot marker checks reject known secrets, identifiers and private paths without echoing values', () => {
  const samples = [
    ['appg' + 'prj_', 'a'.repeat(32)].join(''),
    ['https://chatgpt.com', '/c/', 'a'.repeat(32)].join(''),
    ['https://git.', 'chatgpt-team.site/', 'private'].join(''),
    ['/Users/', 'synthetic-person', '/private'].join(''),
    ['ghp_', 'x'.repeat(35)].join(''),
    ['sk-', 'x'.repeat(40)].join(''),
    ['-----BEGIN ', 'PRIVATE KEY-----'].join(''),
  ];
  for (const sample of samples) {
    let message = '';
    try { auditPublicEntries([{name:'example.md',data:Buffer.from(sample)}]); } catch (error) { message = error.message; }
    assert.ok(message.includes('review required'));
    assert.ok(!message.includes(sample));
  }
  for (const name of ['../private.txt','.git/config','docs/private/review.md','docs/INCIDENTS.md','.openai/hosting.json','.env','runtime.sqlite','bad\nname.md']) assert.throws(() => auditPublicEntries([{name,data:Buffer.from('synthetic')}]), /Unsafe/);
  assert.equal(auditPublicEntries([{name:'LICENSE',data:Buffer.from('MIT')},{name:'.gitignore',data:Buffer.from('node_modules/')}]).files,2);
});

test('clean public snapshot includes the allowlist and manifest, with no private history or runtime state', async t => {
  const directory = await temporary(t), sourceRoot = join(directory,'source'), output = join(directory,'public');
  const files = await collectPublicSourceFiles(root);
  for (const file of files) { const target = join(sourceRoot,file.name); await mkdir(dirname(target),{recursive:true}); await writeFile(target,file.data); }
  await mkdir(join(sourceRoot,'.git'),{recursive:true}); await writeFile(join(sourceRoot,'.git','config'),'synthetic private history');
  await writeFile(join(sourceRoot,'.env'),'synthetic private runtime');
  await writeFile(join(sourceRoot,'.github','workflows','unreviewed.yml'),'name: Unreviewed automation\n');
  await writeFile(join(sourceRoot,'.github','private.json'),'{}\n');
  const result = await preparePublicRepository({sourceRoot,output});
  assert.equal(result.readback_confirmed,true); assert.equal(result.published,false); assert.equal(result.git_history_included,false);
  const manifestText = await readFile(join(output,'PUBLIC_EXPORT_MANIFEST.json'),'utf8'), manifest = JSON.parse(manifestText);
  assert.equal(hash(manifestText),result.manifest_sha256);
  for(const entry of manifest.files)assert.equal(hash(await readFile(join(output,entry.path))),entry.sha256);
  for(const name of ['.git','.env','docs/private','docs/INCIDENTS.md','.openai/hosting.json'])await assert.rejects(lstat(join(output,name)),{code:'ENOENT'});
  assert.deepEqual(manifest.files.filter(entry=>entry.path.startsWith('.github/')).map(entry=>entry.path),['.github/workflows/ci.yml']);
  assert.equal(await readFile(join(output,'.github','workflows','ci.yml'),'utf8'),await readFile(join(root,'.github','workflows','ci.yml'),'utf8'));
  for(const name of ['.github/workflows/unreviewed.yml','.github/private.json'])await assert.rejects(lstat(join(output,name)),{code:'ENOENT'});
  assert.ok((await readdir(output)).includes('public-data'));
  await assert.rejects(preparePublicRepository({sourceRoot,output}),/already exists/);
  assert.equal(await readFile(join(output,'PUBLIC_EXPORT_MANIFEST.json'),'utf8'),manifestText);
  const marker=['ghp_', 'x'.repeat(35)].join('');
  await writeFile(join(sourceRoot,'.github','workflows','ci.yml'),'env:\n  SYNTHETIC_SECRET: "'+marker+'"\n');
  const rejectedOutput=join(directory,'rejected');
  await assert.rejects(preparePublicRepository({sourceRoot,output:rejectedOutput}),/review required/);
  await assert.rejects(lstat(rejectedOutput),{code:'ENOENT'});
});
