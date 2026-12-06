/** Operator-only IndexNow notification. Importing or running without --submit never uses the network. */
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_FILE_BYTES = 2_000_000;
const MAX_URLS = 10_000;
const SETTINGS_KEYS = ['schemaVersion', 'origin', 'host', 'key', 'keyLocation', 'sitemap'];
const fail = code => { throw new Error(code); };
const hash = text => createHash('sha256').update(text).digest('hex');
const within = (root, path) => {
  const part = relative(root, path);
  return part === '' || (!part.startsWith('..' + sep) && part !== '..' && !isAbsolute(part));
};

async function checkDirectory(path) {
  const absolute = resolve(path);
  let current = parse(absolute).root;
  for (const part of absolute.slice(current.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) fail('unsafe_directory');
  }
  return absolute;
}

async function readBounded(directory, file, limit = MAX_FILE_BYTES) {
  if (!/^[a-z0-9][a-z0-9._/-]*$/i.test(file) || file.split('/').some(part => !part || part === '.' || part === '..')) fail('unsafe_input_path');
  const root = await checkDirectory(directory), path = resolve(root, file);
  if (!within(root, path)) fail('unsafe_input_path');
  await checkDirectory(dirname(path));
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size > limit) fail('unsafe_input_file');
    const bytes = Buffer.alloc(before.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    const after = await handle.stat();
    if (length !== before.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs) fail('input_changed');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  } finally { await handle.close(); }
}

function parseSettings(text) {
  const value = JSON.parse(text);
  if (!value || Array.isArray(value) || typeof value !== 'object' || Object.keys(value).some(key => !SETTINGS_KEYS.includes(key)) || SETTINGS_KEYS.some(key => !(key in value))) fail('settings_schema');
  if (value.schemaVersion !== 1 || !/^[a-f0-9]{32}$/.test(value.key)) fail('settings_schema');
  const origin = new URL(value.origin);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.port || origin.pathname !== '/' || origin.search || origin.hash || value.origin !== origin.origin) fail('unsafe_origin');
  if (value.host !== origin.hostname || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin.hostname) || isIP(origin.hostname) || /\.(?:localhost|local|internal|invalid|test)$/.test(origin.hostname)) fail('unsafe_host');
  if (value.keyLocation !== `${origin.origin}/${value.key}.txt`) fail('unsafe_key_location');
  if (!/^[a-z0-9][a-z0-9-]*\.xml$/.test(value.sitemap)) fail('unsafe_sitemap_path');
  return Object.freeze(value);
}

function canonicalFromHtml(html) {
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  const canonicals = tags.filter(tag => /\brel\s*=\s*["']canonical["']/i.test(tag)).map(tag => tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1]);
  if (canonicals.length !== 1 || !canonicals[0]) fail('canonical_missing_or_ambiguous');
  return canonicals[0];
}

function checkedUrl(raw, origin) {
  if (typeof raw !== 'string' || raw.length > 2000) fail('invalid_url');
  const url = new URL(raw);
  if (url.origin !== origin || url.username || url.password || url.search || url.hash || url.href !== raw) fail('off_scope_url');
  if (!/^\/[a-z0-9._/-]*$/i.test(url.pathname) || url.pathname.split('/').some(part => part === '.' || part === '..' || part.startsWith('.'))) fail('unsafe_url_path');
  if (url.pathname !== '/' && !url.pathname.endsWith('/') && !url.pathname.endsWith('.html')) fail('non_html_url');
  return url;
}

function sitemapUrls(xml, origin) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || !/<urlset\b[^>]*>/i.test(xml) || !/<\/urlset>\s*$/.test(xml)) fail('invalid_sitemap');
  const entries = [...xml.matchAll(/<loc>\s*([^<>]*?)\s*<\/loc>/g)].map(match => match[1]);
  if (!entries.length || entries.length > MAX_URLS) fail('sitemap_url_count');
  const urls = entries.map(raw => checkedUrl(raw, origin).href);
  if (new Set(urls).size !== urls.length) fail('duplicate_sitemap_url');
  return urls;
}

export async function loadIndexNowPlan({ directory = join(PROJECT_ROOT, 'dist'), urls = [] } = {}) {
  directory = await checkDirectory(directory);
  const settings = parseSettings(await readBounded(directory, 'indexnow-settings.json', 8192));
  if (canonicalFromHtml(await readBounded(directory, 'index.html')) !== settings.origin + '/') fail('origin_canonical_mismatch');
  if (await readBounded(directory, `${settings.key}.txt`, 128) !== settings.key) fail('local_key_mismatch');
  const sitemap = await readBounded(directory, settings.sitemap);
  const allowlist = sitemapUrls(sitemap, settings.origin);
  const selected = urls.length ? [...new Set(urls.map(url => checkedUrl(url, settings.origin).href))] : allowlist;
  if (selected.some(url => !allowlist.includes(url))) fail('url_not_in_sitemap');
  for (const url of selected) {
    const path = new URL(url).pathname;
    const file = path === '/' ? 'index.html' : path.slice(1) + (path.endsWith('/') ? 'index.html' : '');
    if (canonicalFromHtml(await readBounded(directory, file)) !== url) fail('page_canonical_mismatch');
  }
  return {
    directory,
    sitemap,
    sitemapUrl: `${settings.origin}/${settings.sitemap}`,
    sitemapSha256: hash(sitemap),
    payload: { host: settings.host, key: settings.key, keyLocation: settings.keyLocation, urlList: selected },
    origin: settings.origin,
  };
}

function parseArguments(argv) {
  const args = { directory: join(PROJECT_ROOT, 'dist'), urls: [], submit: false, help: false };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const option = argv[i];
    if (!['--directory', '--url', '--submit', '--receipt', '--help'].includes(option)) fail('unknown_option');
    if (option !== '--url' && seen.has(option)) fail('duplicate_option');
    seen.add(option);
    if (option === '--submit') args.submit = true;
    else if (option === '--help') args.help = true;
    else {
      const value = argv[++i];
      if (!value || value.startsWith('--')) fail('missing_option_value');
      if (option === '--url') args.urls.push(value);
      else if (option === '--directory') args.directory = value;
      else args.receipt = value;
    }
  }
  if (args.submit && !args.receipt) fail('receipt_required');
  if (!args.submit && args.receipt) fail('receipt_requires_submit');
  return args;
}

async function boundedResponseText(response, maximum) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const pieces = []; let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maximum) { await reader.cancel(); fail('response_too_large'); }
      pieces.push(part.value);
    }
  } finally { reader.releaseLock(); }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(pieces));
}

async function verifyRemote(fetchImpl, url, expected, limit) {
  const response = await fetchImpl(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  if (response.status !== 200 || response.redirected || (response.url && response.url !== url)) fail('verification_http_or_redirect');
  if (await boundedResponseText(response, limit) !== expected) fail('verification_content_mismatch');
}

async function prepareReceipt(path, publicDirectory) {
  path = resolve(path);
  if (!path.endsWith('.json') || within(publicDirectory, path) || (within(PROJECT_ROOT, path) && !within(join(PROJECT_ROOT, 'docs', 'private'), path))) fail('receipt_must_be_private');
  await checkDirectory(dirname(path));
  const handle = await open(path, constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  return { path, handle };
}

async function storeReceipt(handle, receipt) {
  const bytes = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset, offset);
    if (!bytesWritten) fail('receipt_write_failed');
    offset += bytesWritten;
  }
  await handle.truncate(bytes.length);
  await handle.sync();
  const check = Buffer.alloc(bytes.length);
  const { bytesRead } = await handle.read(check, 0, check.length, 0);
  if (bytesRead !== bytes.length || !check.equals(bytes)) fail('receipt_readback_failed');
}

async function submitPlan(plan, receiptPath, { fetchImpl, now }) {
  const stored = await prepareReceipt(receiptPath, plan.directory);
  const receipt = {
    schemaVersion: 1, attemptId: randomBytes(16).toString('hex'), createdAt: now(),
    endpoint: ENDPOINT, origin: plan.origin, keyLocation: plan.payload.keyLocation,
    sitemapUrl: plan.sitemapUrl, sitemapSha256: plan.sitemapSha256,
    urls: plan.payload.urlList, payloadSha256: hash(JSON.stringify(plan.payload)),
    outcome: 'prepared', submissionAttempted: false, keyVerified: false,
    publishedSitemapVerified: false, indexingConfirmed: false, citationConfirmed: false,
  };
  try {
    await storeReceipt(stored.handle, receipt);
    await verifyRemote(fetchImpl, plan.payload.keyLocation, plan.payload.key, 128);
    receipt.keyVerified = true;
    await verifyRemote(fetchImpl, plan.sitemapUrl, plan.sitemap, MAX_FILE_BYTES);
    receipt.publishedSitemapVerified = true;
    receipt.outcome = 'sending'; receipt.submissionAttempted = true; receipt.submittedAt = now();
    await storeReceipt(stored.handle, receipt);
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20_000),
      headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(plan.payload),
    });
    receipt.httpStatus = response.status;
    receipt.outcome = response.status === 200 ? 'accepted' : response.status === 202 ? 'pending_key_validation' : 'rejected';
    if (response.redirected || (response.url && response.url !== ENDPOINT)) receipt.outcome = 'rejected';
    try { receipt.responseBody = await boundedResponseText(response, 4096); }
    catch { receipt.responseBodyUnavailable = true; }
    receipt.completedAt = now();
    await storeReceipt(stored.handle, receipt);
    return { ...receipt, receiptPath: stored.path, receiptReadbackConfirmed: true };
  } catch (error) {
    receipt.outcome = receipt.submissionAttempted ? 'submission_unknown' : 'verification_failed';
    receipt.errorCode = String(error.code || error.message || 'unknown_error').slice(0, 240);
    receipt.completedAt = now();
    await storeReceipt(stored.handle, receipt);
    return { ...receipt, receiptPath: stored.path, receiptReadbackConfirmed: true };
  } finally { await stored.handle.close(); }
}

export async function runIndexNow(argv = process.argv.slice(2), { fetchImpl = globalThis.fetch, output = text => console.log(text), now = () => new Date().toISOString() } = {}) {
  const args = parseArguments(argv);
  if (args.help) {
    output('Usage: node scripts/indexnow.mjs [--directory DIST] [--url URL ...] [--submit --receipt PRIVATE_JSON]\nDefault: local dry plan only. Submission checks the deployed key and sitemap; no automatic retry.');
    return { outcome: 'help' };
  }
  const plan = await loadIndexNowPlan(args);
  const result = args.submit
    ? await submitPlan(plan, args.receipt, { fetchImpl, now })
    : { outcome: 'dry_run', origin: plan.origin, endpoint: ENDPOINT, sitemapUrl: plan.sitemapUrl, sitemapSha256: plan.sitemapSha256, payload: plan.payload, submissionAttempted: false, indexingConfirmed: false, citationConfirmed: false };
  output(JSON.stringify(result, null, 2));
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runIndexNow().then(result => {
    if (!['dry_run', 'help', 'accepted', 'pending_key_validation'].includes(result.outcome)) process.exitCode = 1;
  }).catch(error => { console.error(JSON.stringify({ outcome: 'operation_failed', errorCode: String(error.code || error.message), instruction: 'Inspect any private receipt before deciding whether to retry.' })); process.exitCode = 1; });
}
