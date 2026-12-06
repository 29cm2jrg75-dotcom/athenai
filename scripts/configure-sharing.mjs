#!/usr/bin/env node
/* Local metadata preparation only. Never resolves DNS, fetches or publishes. */
import { readFile, lstat, open, rename, unlink } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePublicShareUrl, validateGitHubRepoUrl } from '../dist/share.mjs';

const escapeAttribute = value => String(value).replace(/[&"<>]/g, character => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[character]);
const decodeAttribute = value => value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, entity => {
  const names = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' };
  const lowered = entity.toLowerCase();
  if (names[lowered]) return names[lowered];
  const number = lowered.startsWith('&#x') ? parseInt(lowered.slice(3, -1), 16) : parseInt(lowered.slice(2, -1), 10);
  return Number.isInteger(number) && number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
});

function attributes(tag) {
  const result = Object.create(null);
  let cursor = tag.match(/^<[a-z][a-z0-9:-]*/i)?.[0].length;
  if (!cursor) throw new Error('html_attributes');
  while (cursor < tag.length) {
    while (/\s/.test(tag[cursor] || '') && cursor < tag.length) cursor++;
    if (tag[cursor] === '>' || tag.slice(cursor) === '/>') break;
    const nameMatch = tag.slice(cursor).match(/^[a-z_:][a-z0-9_.:-]*/i);
    if (!nameMatch) throw new Error('html_attributes');
    const name = nameMatch[0].toLowerCase(); cursor += nameMatch[0].length;
    if (Object.hasOwn(result, name)) throw new Error('html_attributes');
    while (/\s/.test(tag[cursor] || '') && cursor < tag.length) cursor++;
    let value = '';
    if (tag[cursor] === '=') {
      cursor++;
      while (/\s/.test(tag[cursor] || '') && cursor < tag.length) cursor++;
      const quote = tag[cursor];
      if (quote === '"' || quote === "'") {
        const end = tag.indexOf(quote, cursor + 1);
        if (end < 0) throw new Error('html_attributes');
        value = tag.slice(cursor + 1, end); cursor = end + 1;
      } else {
        const match = tag.slice(cursor).match(/^[^\s>]+/);
        if (!match || /["'<=`]/.test(match[0])) throw new Error('html_attributes');
        value = match[0]; cursor += value.length;
      }
    }
    result[name] = decodeAttribute(value);
    if (['name', 'property', 'rel'].includes(name) && result[name].includes('&')) throw new Error('html_attributes');
  }
  return result;
}

function rewriteHeadMetadata(head) {
  const targetNames = new Set(['athenos-public-url', 'athenos-github-url', 'twitter:image']);
  const targetProperties = new Set(['og:url', 'og:image']);
  let cursor = 0, output = '';
  while (cursor < head.length) {
    const start = head.indexOf('<', cursor);
    if (start < 0) {
      if (head.slice(cursor).trim()) throw new Error('html_metadata');
      return output + head.slice(cursor);
    }
    const gap = head.slice(cursor, start);
    if (gap.trim()) throw new Error('html_metadata');
    output += gap;
    if (head.startsWith('<!--', start)) {
      const end = head.indexOf('-->', start + 4);
      if (end < 0) throw new Error('html_metadata');
      const body = head.slice(start + 4, end);
      // Deliberately support only unambiguous ordinary comments. HTML's
      // abrupt/incorrect endings (--!>, <!-->, <!--->) must never hide an
      // active old sharing tag from this local metadata transformation.
      if (/^(?:>|->)/.test(body) || body.includes('--') || head.slice(start + 4, end + 3).includes('<!--') || body.endsWith('<!-')) throw new Error('html_metadata');
      output += head.slice(start, end + 3); cursor = end + 3; continue;
    }
    if (head.startsWith('<!', start) || head.startsWith('<?', start)) throw new Error('html_metadata');
    let quote = '', end = start + 1;
    for (; end < head.length; end++) {
      const character = head[end];
      if (quote) { if (character === quote) quote = ''; }
      else if (character === '"' || character === "'") quote = character;
      else if (character === '>') break;
    }
    if (end >= head.length || quote) throw new Error('html_metadata');
    const tag = head.slice(start, end + 1), name = tag.match(/^<([a-z][a-z0-9:-]*)\b/i)?.[1]?.toLowerCase();
    // This tool edits this project's static head, rather than trying to
    // implement every browser parsing mode (noscript/template/foreign HTML).
    if (!['meta', 'link', 'base', 'title', 'script', 'style'].includes(name)) throw new Error('html_metadata');
    if (name === 'script' || name === 'style' || name === 'title') {
      const closing = new RegExp(`</${name}\\b`, 'gi'); closing.lastIndex = end + 1;
      const match = closing.exec(head);
      if (!match) throw new Error('html_metadata');
      const closeEnd = head.indexOf('>', match.index);
      if (closeEnd < 0 || !new RegExp(`^</${name}\\s*>$`, 'i').test(head.slice(match.index, closeEnd + 1))) throw new Error('html_metadata');
      const rawBody = head.slice(end + 1, match.index);
      if (name === 'script' && /<!--|<script\b/i.test(rawBody)) throw new Error('html_metadata');
      output += head.slice(start, closeEnd + 1); cursor = closeEnd + 1; continue;
    }
    let remove = false;
    if (name === 'meta' || name === 'link') {
      const values = attributes(tag);
      remove = name === 'meta'
        ? targetNames.has(values.name?.toLowerCase()) || targetProperties.has(values.property?.toLowerCase())
        : values.rel?.toLowerCase().split(/\s+/).includes('canonical');
    }
    if (!remove) output += tag;
    cursor = end + 1;
  }
  return output;
}

/** Pure transformation; returns a reviewable plan before any file operation. */
export function configureSharingHtml(html, { publicUrl, githubUrl = '' } = {}) {
  const checkedPublic = validatePublicShareUrl(publicUrl);
  if (!checkedPublic.ok) return { ok: false, error: 'public_url', reason: checkedPublic.reason };
  const checkedGithub = githubUrl === '' ? { ok: true, url: '' } : validateGitHubRepoUrl(githubUrl);
  if (!checkedGithub.ok) return { ok: false, error: 'github_url', reason: checkedGithub.reason };
  if (typeof html !== 'string' || Buffer.byteLength(html) > 1000000) return { ok: false, error: 'html_size' };
  const opens = [...html.matchAll(/<head(?:\s[^>]*)?>/gi)], closes = [...html.matchAll(/<\/head\s*>/gi)];
  if (opens.length !== 1 || closes.length !== 1 || opens[0].index >= closes[0].index) return { ok: false, error: 'html_head' };
  const start = opens[0].index + opens[0][0].length, end = closes[0].index;
  let head;
  try { head = rewriteHeadMetadata(html.slice(start, end)); }
  catch (error) { return { ok: false, error: error.message === 'html_attributes' ? 'html_attributes' : 'html_metadata' }; }
  const site = new URL(checkedPublic.url);
  // An explicit index.html URL uses its directory. Otherwise the supplied path
  // is a site directory, including when its trailing slash was omitted.
  if (!/\.html?$/i.test(site.pathname) && !site.pathname.endsWith('/')) site.pathname += '/';
  const imageUrl = new URL('athenos-mark.png', site).href;
  const publicValue = escapeAttribute(checkedPublic.url), githubValue = escapeAttribute(checkedGithub.url), imageValue = escapeAttribute(imageUrl);
  const tags = [
    `  <meta name="athenos-public-url" content="${publicValue}">`,
    `  <meta name="athenos-github-url" content="${githubValue}">`,
    `  <link rel="canonical" href="${publicValue}">`,
    `  <meta property="og:url" content="${publicValue}">`,
    `  <meta property="og:image" content="${imageValue}">`,
    `  <meta name="twitter:image" content="${imageValue}">`,
  ].join('\n');
  head = head.replace(/\s*$/, '\n') + tags + '\n';
  return { ok: true, public_url: checkedPublic.url, github_url: checkedGithub.url,
    image_url: imageUrl, html: html.slice(0, start) + head + html.slice(end) };
}

function parseArguments(argv) {
  const values = new Map(), flags = new Set();
  for (let index = 0; index < argv.length; index++) {
    const key = argv[index];
    if (key === '--dry-run' || key === '--help') {
      if (flags.has(key)) return { ok: false, error: 'duplicate_option' };
      flags.add(key); continue;
    }
    if (!['--public-url', '--github-url', '--file'].includes(key) || values.has(key)
      || argv[index + 1] === undefined || argv[index + 1].startsWith('--')) return { ok: false, error: 'arguments' };
    values.set(key, argv[++index]);
  }
  if (flags.has('--help')) return { ok: true, help: true };
  if (!values.has('--public-url')) return { ok: false, error: 'public_url_required' };
  return { ok: true, publicUrl: values.get('--public-url'), githubUrl: values.get('--github-url') || '',
    file: values.get('--file') ? resolve(values.get('--file')) : fileURLToPath(new URL('../dist/index.html', import.meta.url)),
    dryRun: flags.has('--dry-run') };
}

export async function runConfigureSharing(argv, output = value => process.stdout.write(value + '\n')) {
  const args = parseArguments(argv);
  const report = value => output(JSON.stringify(value, null, 2));
  if (!args.ok) { report(args); return 1; }
  if (args.help) {
    output('node scripts/configure-sharing.mjs --public-url HTTPS_URL [--github-url GITHUB_REPO_URL] [--dry-run] [--file local-index.html]');
    output('Local metadata only. Omitted --github-url clears the GitHub setting. No network or publication.');
    return 0;
  }
  if (extname(args.file).toLowerCase() !== '.html') { report({ ok: false, error: 'html_file_required' }); return 1; }
  let temporary = '', ownedTemporary = false;
  try {
    const info = await lstat(args.file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 1000000) { report({ ok: false, error: 'html_file_required' }); return 1; }
    const original = await readFile(args.file, 'utf8');
    const plan = configureSharingHtml(original, args);
    if (!plan.ok) { report(plan); return 1; }
    const summary = { ok: true, dry_run: args.dryRun, file: args.file,
      public_url: plan.public_url, github_url: plan.github_url, image_url: plan.image_url,
      network_performed: false, published: false };
    if (args.dryRun) { report({ ...summary, written: false }); return 0; }
    temporary = args.file + `.sharing-${process.pid}.tmp`;
    const handle = await open(temporary, 'wx', info.mode & 0o777);
    ownedTemporary = true;
    try { await handle.writeFile(plan.html, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    if (await readFile(args.file, 'utf8') !== original) { report({ ok: false, error: 'file_changed', written: false }); return 1; }
    await rename(temporary, args.file); ownedTemporary = false;
    const confirmed = await readFile(args.file, 'utf8') === plan.html;
    report({ ...summary, ok: confirmed, written: confirmed, readback_confirmed: confirmed,
      ...(confirmed ? {} : { error: 'write_unconfirmed' }) });
    return confirmed ? 0 : 1;
  } catch {
    report({ ok: false, error: 'file_operation_unconfirmed', readback_confirmed: false, published: false });
    return 1;
  } finally {
    if (ownedTemporary && temporary) { try { await unlink(temporary); } catch { /* No retry or unrelated deletion. */ } }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runConfigureSharing(process.argv.slice(2));
}
