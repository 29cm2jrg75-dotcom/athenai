import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server/app.mjs';
import { DISTRIBUTION_FILES } from '../scripts/distribution-files.mjs';
import { collectPublicSourceFiles } from '../scripts/package-source.mjs';

const attributes = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/g)].map(([, key, , value]) => [key.toLowerCase(), unescapeText(value)]));
const unescapeText = value => String(value).replace(/&#(x[0-9a-f]+|[0-9]+);|&(amp|quot|apos|lt|gt);/gi, (whole, numeric, named) => {
  if (numeric) return String.fromCodePoint(numeric[0].toLowerCase() === 'x' ? parseInt(numeric.slice(1), 16) : Number(numeric));
  return { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }[named.toLowerCase()];
});
const textContent = html => unescapeText(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const meta = (html, name) => [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => attributes(match[0])).find(attrs => attrs.name?.toLowerCase() === name)?.content;
const canonical = html => [...html.matchAll(/<link\b[^>]*>/gi)].map(match => attributes(match[0])).find(attrs => attrs.rel === 'canonical')?.href;
const MIME = {
  html: 'text/html', css: 'text/css', mjs: 'text/javascript', json: 'application/json', xml: 'application/xml',
  mp4: 'video/mp4', vtt: 'text/vtt', png: 'image/png', md: 'text/plain', txt: 'text/plain',
};

function rawRequest(origin, path) {
  const url = new URL(origin);
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: url.hostname, port: url.port, path, method: 'GET', headers: { Host: url.host } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    request.on('error', reject); request.end();
  });
}

// Independent, bounded ISO BMFF metadata read; the test does not require ffprobe
// to be installed in every environment where the Node test suite runs.
function boxes(bytes, start = 0, end = bytes.length) {
  const result = [];
  for (let offset = start; offset < end;) {
    assert.ok(offset + 8 <= end, 'complete MP4 box header');
    let size = bytes.readUInt32BE(offset), header = 8;
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (size === 1) { assert.ok(offset + 16 <= end); size = Number(bytes.readBigUInt64BE(offset + 8)); header = 16; }
    if (size === 0) size = end - offset;
    assert.ok(Number.isSafeInteger(size) && size >= header && offset + size <= end, 'bounded MP4 box');
    result.push({ type, start: offset + header, end: offset + size }); offset += size;
  }
  return result;
}

function mp4Metadata(bytes) {
  const moov = boxes(bytes).find(box => box.type === 'moov'); assert.ok(moov, 'movie metadata exists');
  const children = boxes(bytes, moov.start, moov.end);
  const mvhd = children.find(box => box.type === 'mvhd'); assert.ok(mvhd);
  const version = bytes[mvhd.start]; assert.ok([0, 1].includes(version));
  const timescale = bytes.readUInt32BE(mvhd.start + (version === 1 ? 20 : 12));
  const duration = version === 1 ? Number(bytes.readBigUInt64BE(mvhd.start + 24)) : bytes.readUInt32BE(mvhd.start + 16);
  const tracks = children.filter(box => box.type === 'trak').map(trak => {
    const trackBoxes = boxes(bytes, trak.start, trak.end), tkhd = trackBoxes.find(box => box.type === 'tkhd');
    const mdia = trackBoxes.find(box => box.type === 'mdia'); assert.ok(tkhd && mdia);
    const mediaBoxes = boxes(bytes, mdia.start, mdia.end), hdlr = mediaBoxes.find(box => box.type === 'hdlr'); assert.ok(hdlr);
    const kind = bytes.toString('ascii', hdlr.start + 8, hdlr.start + 12);
    if (kind !== 'vide') return { kind };
    const minf = mediaBoxes.find(box => box.type === 'minf'); assert.ok(minf);
    const stbl = boxes(bytes, minf.start, minf.end).find(box => box.type === 'stbl'); assert.ok(stbl);
    const stsd = boxes(bytes, stbl.start, stbl.end).find(box => box.type === 'stsd'); assert.ok(stsd);
    const entries = boxes(bytes, stsd.start + 8, stsd.end); assert.ok(entries.length);
    return { kind, codec: entries[0].type, width: bytes.readUInt32BE(tkhd.end - 8) / 65536, height: bytes.readUInt32BE(tkhd.end - 4) / 65536 };
  });
  assert.ok(timescale > 0);
  return { duration: duration / timescale, tracks };
}

test('public discovery distribution is served completely without extending private access', async t => {
  const app = createApp({ origin: 'http://127.0.0.1:0' });
  t.after(() => app.close());
  await app.listen({ port: 0 });
  const root = new URL('/', app.origin), cache = new Map();
  const get = async target => {
    const url = new URL(target, root); assert.equal(url.origin, root.origin, 'test never contacts an external service');
    url.hash = '';
    if (!cache.has(url.href)) cache.set(url.href, (async () => {
      const response = await fetch(url, { redirect: 'manual' });
      return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()), url };
    })());
    return cache.get(url.href);
  };

  await t.test('every allowlisted distribution file returns its exact bytes and correct MIME', async () => {
    assert.equal(new Set(DISTRIBUTION_FILES).size, DISTRIBUTION_FILES.length);
    for (const file of DISTRIBUTION_FILES) {
      const served = await get('/' + file);
      assert.equal(served.status, 200, file);
      const expected = await readFile(new URL('../dist/' + file, import.meta.url));
      assert.deepEqual(served.bytes, expected, file + ': no fallback or substituted body');
      assert.equal(Number(served.headers.get('content-length')), expected.length, file);
      assert.equal(served.headers.get('x-content-type-options'), 'nosniff', file);
      const extension = file.split('.').at(-1);
      assert.ok(MIME[extension], file + ': tested MIME mapping exists');
      assert.equal(served.headers.get('content-type')?.split(';')[0], MIME[extension], file);
    }
    t.diagnostic(`Verified ${DISTRIBUTION_FILES.length} distribution files through HTTP.`);
  });

  await t.test('all 61 sitemap URLs return indexable HTML with their own canonical', async () => {
    const sitemap = await get('/sitemap.xml'); assert.equal(sitemap.status, 200);
    const urls = [...sitemap.bytes.toString().matchAll(/<loc>(.*?)<\/loc>/g)].map(match => unescapeText(match[1]));
    assert.equal(urls.length, 61); assert.equal(new Set(urls).size, 61);
    for (const path of ['/spread/', '/en/spread/']) assert.ok(urls.some(url => new URL(url).pathname === path), path);
    for (const absolute of urls) {
      const published = new URL(absolute);
      assert.equal(published.search, ''); assert.equal(published.hash, '');
      const served = await get(published.pathname), html = served.bytes.toString('utf8');
      assert.equal(served.status, 200, absolute);
      assert.equal(served.headers.get('content-type')?.split(';')[0], 'text/html', absolute);
      assert.doesNotMatch(meta(html, 'robots') || '', /\b(?:noindex|none)\b/i, absolute);
      assert.doesNotMatch(served.headers.get('x-robots-tag') || '', /\b(?:noindex|none)\b/i, absolute);
      assert.equal(canonical(html), absolute, 'sitemap URL is not a duplicate canonical: ' + absolute);
      assert.match(html, /<h1(?:\s|>)/, absolute);
    }
  });

  await t.test('new HTML navigation, fragments, modules, media, and downloads resolve locally', async () => {
    const newPages = DISTRIBUTION_FILES.filter(file => file.endsWith('.html') && /^(?:en\/)?(?:scenarios|results|embed|demos|spread)\//.test(file));
    assert.equal(newPages.length, 106);
    let checked = 0;
    for (const file of newPages) {
      const path = '/' + file.replace(/index\.html$/, ''), pageUrl = new URL(path, root);
      const page = await get(path); assert.equal(page.status, 200, file);
      const html = page.bytes.toString('utf8');
      const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => unescapeText(match[1])));
      for (const match of html.matchAll(/<(?:a|script|link|img|source|track|video|iframe)\b[^>]*>/gi)) {
        const attrs = attributes(match[0]);
        // Canonical/hreflang identify the published origin; ordinary resources
        // and navigation must work on this independent preview origin too.
        if (match[0].startsWith('<link') && (attrs.rel === 'canonical' || attrs.hreflang)) continue;
        for (const reference of [attrs.href, attrs.src, attrs.poster].filter(Boolean)) {
          const target = new URL(reference, pageUrl);
          assert.equal(target.origin, root.origin, file + ': local reference ' + reference);
          if (target.pathname === pageUrl.pathname && !target.search && target.hash) {
            assert.ok(ids.has(decodeURIComponent(target.hash.slice(1))), file + ': local fragment ' + reference); continue;
          }
          const response = await get(target);
          assert.equal(response.status, 200, file + ' → ' + reference);
          if (target.hash) assert.ok(new RegExp(`\\bid=["']${decodeURIComponent(target.hash.slice(1)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(response.bytes.toString('utf8')));
          checked++;
        }
      }
    }
    t.diagnostic(`Verified ${checked} internal references across ${newPages.length} new HTML pages.`);
  });

  await t.test('only embed documents permit framing and all other surfaces retain DENY', async () => {
    let embeds = 0;
    for (const file of DISTRIBUTION_FILES.filter(file => file.endsWith('.html'))) {
      const response = await get('/' + file);
      const frameRule = response.headers.get('content-security-policy')?.match(/(?:^|;)\s*frame-ancestors\s+([^;]+)/)?.[1].trim();
      if (/^(?:en\/)?embed\/[a-z-]+\/index\.html$/.test(file)) {
        embeds++; assert.equal(frameRule, '*', file); assert.equal(response.headers.get('x-frame-options'), null, file);
      } else {
        assert.equal(frameRule, "'none'", file); assert.equal(response.headers.get('x-frame-options'), 'DENY', file);
      }
      assert.match(response.headers.get('content-security-policy'), /connect-src 'none'/, file);
    }
    assert.equal(embeds, 10);
    for (const path of ['/', '/portal/', '/api/health', '/embed/unknown/']) {
      const response = await get(path);
      assert.equal(response.headers.get('x-frame-options'), 'DENY', path);
      assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/, path);
    }
  });

  await t.test('new route prefixes do not expose private files, encoded traversal, or unknown variants', async () => {
    const blocked = [
      '/.env', '/.git/config', '/.openai/hosting.json', '/server/app.mjs', '/scripts/discovery-data.mjs', '/docs/INCIDENTS.md',
      '/.athenos-data/laboratory.sqlite', '/knowledge/private.json', '/results/lost-condition/v1/8/',
      '/results/__proto__/v1/7/', '/embed/unknown/', '/en/embed/../../server/app.mjs',
      '/scenarios/lost-condition/../../../server/app.mjs', '/knowledge/..%2fserver/app.mjs',
      '/results/%2e%2e/server/app.mjs', '/embed/%2e%2e%2fserver/app.mjs', '/media/%5c..%5c.env', '/knowledge/%00index.json',
    ];
    for (const path of blocked) {
      const response = await rawRequest(app.origin, path);
      assert.equal(response.status, 404, path);
      assert.equal(response.headers['x-frame-options'], 'DENY', path);
      assert.match(response.headers['content-security-policy'], /frame-ancestors 'none'/, path);
      assert.doesNotMatch(response.body, /node:sqlite|workspace\/|BEGIN PRIVATE KEY|SCENARIOS\s*=/, path);
    }
  });

  await t.test('VideoObject, captions, and watch-page dimensions match the actual twelve-second H.264 media', async () => {
    for (const lang of ['ru', 'en']) {
      const path = lang === 'ru' ? '/demos/' : '/en/demos/';
      const response = await get(path), html = response.bytes.toString('utf8');
      const objects = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
      const video = objects.find(value => value['@type'] === 'VideoObject'); assert.ok(video, path);
      assert.equal(video.inLanguage, lang); assert.equal(video.duration, 'PT12S');
      assert.equal(new URL(video.contentUrl).pathname, `/media/halab-lost-condition-${lang}.mp4`);
      assert.equal(new URL(video.thumbnailUrl).pathname, `/media/halab-lost-condition-${lang}.png`);
      const media = await get(new URL(video.contentUrl).pathname), measured = mp4Metadata(media.bytes);
      assert.ok(Math.abs(measured.duration - 12) < 0.05, `${lang}: actual duration ${measured.duration}`);
      assert.equal(measured.tracks.filter(track => track.kind === 'vide').length, 1);
      assert.equal(measured.tracks.some(track => track.kind === 'soun'), false, 'watch page truthfully labels the animation silent');
      const track = measured.tracks.find(track => track.kind === 'vide');
      assert.equal(track.codec, 'avc1'); assert.equal(track.width, 720); assert.equal(track.height, 1280);
      const videoTag = attributes(html.match(/<video\b[^>]*>/)[0]);
      assert.equal(Number(videoTag.width), track.width); assert.equal(Number(videoTag.height), track.height);
      const caption = await get(`/media/halab-lost-condition-${lang}.vtt`), vtt = caption.bytes.toString('utf8');
      assert.match(vtt, /^WEBVTT\s/); assert.match(vtt, /00:00:09\.000 --> 00:00:12\.000/);
      assert.equal((vtt.match(/ --> /g) || []).length, 4);
      const transcript = html.match(/<ol>([\s\S]*?)<\/ol>/)[1];
      const visibleTranscript = [...transcript.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(match => textContent(match[1])).join(' ');
      assert.equal(video.transcript, visibleTranscript, 'structured transcript matches the visible transcript');
      const image = await get(new URL(video.thumbnailUrl).pathname);
      assert.deepEqual(image.bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }
  });

  await t.test('source redistribution contains exact distribution assets without runtime-private files', async () => {
    const files = await collectPublicSourceFiles(), indexed = new Map(files.map(file => [file.name, file.data]));
    assert.equal(indexed.size, files.length, 'no duplicate archive members');
    for (const file of DISTRIBUTION_FILES) {
      assert.ok(indexed.has('dist/' + file), file + ': included in source redistribution');
      assert.deepEqual(indexed.get('dist/' + file), (await get('/' + file)).bytes, file);
    }
    for (const path of indexed.keys()) assert.doesNotMatch(path, /(?:^|\/)(?:\.env|\.athenos-data|\.git)(?:\/|$)|\.sqlite(?:-|$)|(?:^|\/)INCIDENTS\.md$/i, path);
  });
});
