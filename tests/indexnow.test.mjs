import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadIndexNowPlan, runIndexNow } from '../scripts/indexnow.mjs';

const ORIGIN = 'https://halab.example.org';
const KEY = '0123456789abcdef0123456789abcdef';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const URLS = [ORIGIN + '/learn/example/', ORIGIN + '/en/learn/example/'];
const html = url => `<html><head><link rel="canonical" href="${url}"></head><body>Public example</body></html>`;
const noOutput = () => {};

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'halab-indexnow-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'dist');
  await mkdir(directory);
  const settings = { schemaVersion: 1, origin: ORIGIN, host: 'halab.example.org', key: KEY, keyLocation: `${ORIGIN}/${KEY}.txt`, sitemap: 'discovery-sitemap.xml' };
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${URLS.map(url => `<url><loc>${url}</loc></url>`).join('\n')}\n</urlset>\n`;
  await writeFile(join(directory, 'indexnow-settings.json'), JSON.stringify(settings));
  await writeFile(join(directory, `${KEY}.txt`), KEY);
  await writeFile(join(directory, 'discovery-sitemap.xml'), sitemap);
  await writeFile(join(directory, 'index.html'), html(ORIGIN + '/'));
  for (const url of URLS) {
    const path = join(directory, new URL(url).pathname);
    await mkdir(path, { recursive: true });
    await writeFile(join(path, 'index.html'), html(url));
  }
  return { root, directory, settings, sitemap, receipt: join(root, 'receipt.json') };
}

function remote(f, postStatus = 200) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url === f.settings.keyLocation && options.method === 'GET') return new Response(KEY);
    if (url === ORIGIN + '/discovery-sitemap.xml' && options.method === 'GET') return new Response(f.sitemap);
    if (url === ENDPOINT && options.method === 'POST') return new Response('', { status: postStatus });
    throw new Error('unexpected_request');
  };
  return { calls, fetchImpl };
}

test('default dry plan reads the discovery allowlist without network or writes', async t => {
  const f = await fixture(t), messages = [];
  const result = await runIndexNow(['--directory', f.directory], {
    fetchImpl: () => { throw new Error('network_must_not_run'); }, output: text => messages.push(JSON.parse(text)),
  });
  assert.equal(result.outcome, 'dry_run');
  assert.deepEqual(result.payload.urlList, URLS);
  assert.equal(result.submissionAttempted, false);
  assert.equal(result.indexingConfirmed, false);
  assert.equal(result.citationConfirmed, false);
  assert.deepEqual(await readdir(f.root), ['dist']);
  assert.deepEqual(messages, [result]);
});

test('explicit URL selection requires both the configured origin and sitemap membership', async t => {
  const f = await fixture(t);
  const plan = await loadIndexNowPlan({ directory: f.directory, urls: [URLS[1], URLS[1]] });
  assert.deepEqual(plan.payload.urlList, [URLS[1]]);
  for (const url of ['https://outside.example.org/learn/example/', ORIGIN + '/not-listed/', URLS[0] + '?secret=example', URLS[0] + '#section']) {
    await assert.rejects(loadIndexNowPlan({ directory: f.directory, urls: [url] }), /off_scope_url|url_not_in_sitemap/);
  }
});

test('settings cannot redirect verification to another host or escape the public root', async t => {
  const f = await fixture(t);
  for (const change of [
    { keyLocation: 'https://outside.example.org/key.txt' },
    { host: 'outside.example.org' },
    { sitemap: '../outside.xml' },
    { origin: 'https://outside.example.org', host: 'outside.example.org', keyLocation: `https://outside.example.org/${KEY}.txt` },
  ]) {
    await writeFile(join(f.directory, 'indexnow-settings.json'), JSON.stringify({ ...f.settings, ...change }));
    await assert.rejects(loadIndexNowPlan({ directory: f.directory }), /unsafe_key_location|unsafe_host|unsafe_sitemap_path|origin_canonical_mismatch/);
  }
});

test('a tampered sitemap or page canonical is rejected before any remote request', async t => {
  const f = await fixture(t);
  await writeFile(join(f.directory, 'discovery-sitemap.xml'), f.sitemap.replace(URLS[0], 'https://outside.example.org/'));
  await assert.rejects(loadIndexNowPlan({ directory: f.directory }), /off_scope_url/);
  await writeFile(join(f.directory, 'discovery-sitemap.xml'), f.sitemap);
  await writeFile(join(f.directory, 'learn/example/index.html'), html(URLS[1]));
  await assert.rejects(loadIndexNowPlan({ directory: f.directory }), /page_canonical_mismatch/);
});

test('symlinked files and symlinked public directories are refused', async t => {
  const f = await fixture(t);
  const target = join(f.root, 'outside.txt');
  await writeFile(target, KEY);
  await rm(join(f.directory, `${KEY}.txt`));
  await symlink(target, join(f.directory, `${KEY}.txt`));
  await assert.rejects(loadIndexNowPlan({ directory: f.directory }), /ELOOP/);
  const linked = join(f.root, 'linked');
  await symlink(f.directory, linked);
  await assert.rejects(loadIndexNowPlan({ directory: linked }), /unsafe_directory/);
  assert.equal(await readFile(target, 'utf8'), KEY);
});

test('submit requires a private fresh receipt before any network request', async t => {
  const f = await fixture(t), network = remote(f);
  const options = { fetchImpl: network.fetchImpl, output: noOutput };
  await assert.rejects(runIndexNow(['--directory', f.directory, '--submit'], options), /receipt_required/);
  await assert.rejects(runIndexNow(['--directory', f.directory, '--submit', '--receipt', join(f.directory, 'receipt.json')], options), /receipt_must_be_private/);
  await writeFile(f.receipt, 'existing receipt');
  await assert.rejects(runIndexNow(['--directory', f.directory, '--submit', '--receipt', f.receipt], options), /EEXIST/);
  assert.equal(await readFile(f.receipt, 'utf8'), 'existing receipt');
  assert.equal(network.calls.length, 0);
});

test('wrong, oversized or redirected key responses stop before POST', async t => {
  const f = await fixture(t);
  const cases = [
    () => new Response('wrong key'),
    () => new Response('x'.repeat(129)),
    () => new Response('', { status: 302, headers: { Location: 'https://outside.example.org/' } }),
  ];
  for (let i = 0; i < cases.length; i++) {
    const calls = [];
    const result = await runIndexNow(['--directory', f.directory, '--submit', '--receipt', join(f.root, `failure-${i}.json`)], {
      output: noOutput, fetchImpl: async (url, options) => { calls.push({ url, options }); return cases[i](); },
    });
    assert.equal(result.outcome, 'verification_failed');
    assert.equal(result.submissionAttempted, false);
    assert.equal(result.receiptReadbackConfirmed, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.redirect, 'manual');
    assert.equal(calls[0].options.method, 'GET');
  }
});

test('the deployed discovery sitemap must exactly match the locally reviewed inventory', async t => {
  const f = await fixture(t), calls = [];
  const result = await runIndexNow(['--directory', f.directory, '--submit', '--receipt', f.receipt], {
    output: noOutput,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return new Response(calls.length === 1 ? KEY : f.sitemap + ' '); },
  });
  assert.equal(result.keyVerified, true);
  assert.equal(result.publishedSitemapVerified, false);
  assert.equal(result.submissionAttempted, false);
  assert.equal(result.outcome, 'verification_failed');
  assert.equal(calls.length, 2);
});

test('HTTP 200 records acceptance after exact key/sitemap checks, never indexing or citation', async t => {
  const f = await fixture(t), network = remote(f);
  const result = await runIndexNow(['--directory', f.directory, '--url', URLS[0], '--submit', '--receipt', f.receipt], {
    output: noOutput, fetchImpl: network.fetchImpl, now: () => '2026-12-06T12:00:00.000Z',
  });
  assert.deepEqual(network.calls.map(call => call.options.method), ['GET', 'GET', 'POST']);
  assert.ok(network.calls.every(call => call.options.redirect === 'manual'));
  assert.equal(network.calls[2].url, ENDPOINT);
  assert.deepEqual(JSON.parse(network.calls[2].options.body).urlList, [URLS[0]]);
  assert.equal(result.outcome, 'accepted');
  assert.equal(result.keyVerified, true);
  assert.equal(result.publishedSitemapVerified, true);
  assert.equal(result.indexingConfirmed, false);
  assert.equal(result.citationConfirmed, false);
  assert.equal(result.receiptReadbackConfirmed, true);
  const stored = JSON.parse(await readFile(f.receipt, 'utf8'));
  assert.equal(stored.outcome, 'accepted');
  assert.deepEqual(stored.urls, [URLS[0]]);
  assert.equal((await stat(f.receipt)).mode & 0o777, 0o600);
});

test('HTTP 202 remains pending key validation and HTTP 403 is rejected', async t => {
  const f = await fixture(t);
  for (const [status, outcome] of [[202, 'pending_key_validation'], [403, 'rejected']]) {
    const network = remote(f, status);
    const result = await runIndexNow(['--directory', f.directory, '--submit', '--receipt', join(f.root, `status-${status}.json`)], { output: noOutput, fetchImpl: network.fetchImpl });
    assert.equal(result.outcome, outcome);
    assert.equal(result.httpStatus, status);
    assert.equal(result.indexingConfirmed, false);
    assert.equal(network.calls.length, 3);
  }
});

test('an uncertain POST result is recorded once without an automatic retry', async t => {
  const f = await fixture(t), network = remote(f), calls = [];
  const result = await runIndexNow(['--directory', f.directory, '--submit', '--receipt', f.receipt], {
    output: noOutput,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (options.method === 'POST') throw new TypeError('fetch failed');
      return network.fetchImpl(url, options);
    },
  });
  assert.equal(result.outcome, 'submission_unknown');
  assert.equal(result.submissionAttempted, true);
  assert.equal(result.indexingConfirmed, false);
  assert.equal(calls.filter(call => call.options.method === 'POST').length, 1);
  assert.equal(JSON.parse(await readFile(f.receipt, 'utf8')).outcome, 'submission_unknown');
});

test('ambiguous CLI options are refused, and help does not read files or use the network', async () => {
  await assert.rejects(runIndexNow(['--submit', '--submit', '--receipt', '/unused.json'], { output: noOutput }), /duplicate_option/);
  await assert.rejects(runIndexNow(['--unknown'], { output: noOutput }), /unknown_option/);
  const result = await runIndexNow(['--help', '--directory', '/does-not-exist'], { output: noOutput, fetchImpl: () => { throw new Error('unexpected_network'); } });
  assert.equal(result.outcome, 'help');
});
