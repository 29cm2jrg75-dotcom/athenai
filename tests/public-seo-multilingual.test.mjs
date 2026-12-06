import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PUBLIC_LANGUAGES, PUBLIC_PAGES, publicPage } from '../scripts/public-pages.mjs';
import { loadPublicContent, validatePublicContent, renderPublicPages, renderPublicPage, normalizePublicBase, buildPublicPages, escapeHtml } from '../scripts/build-public-pages.mjs';
import { planPublicSite } from '../scripts/configure-public-site.mjs';
import { LANGUAGES } from '../dist/i18n.mjs';

const catalogs = await loadPublicContent();
const application = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const publicUrl = 'https://halab.example.org/lab/';
const rendered = renderPublicPages(catalogs, { publicUrl });
const plan = planPublicSite({ 'index.html': application, ...rendered.files }, { publicUrl });
const head = html => html.slice(0, html.indexOf('</head>'));
const jsonLd = html => JSON.parse(html.match(/<script type="application\/ld\+json" id="athenos-public-schema">([\s\S]*?)<\/script>/)[1]);

test('the twelve real documentation languages match the UI, preserve Russian URLs and include Arabic direction', () => {
  assert.deepEqual(PUBLIC_LANGUAGES.map(item => item.id), LANGUAGES.map(item => item.id));
  assert.equal(PUBLIC_PAGES.length, 24);
  assert.equal(new Set(PUBLIC_PAGES.map(page => page.file)).size, 24);
  assert.equal(publicPage('ru', 'about').path, 'about/');
  assert.equal(publicPage('ru', 'guide').path, 'guide/');
  assert.equal(PUBLIC_LANGUAGES.find(item => item.id === 'ar').dir, 'rtl');
  assert.equal(PUBLIC_LANGUAGES.find(item => item.id === 'zh').lang, 'zh-Hans');
  assert.throws(() => publicPage('ru', '__proto__'), /unknown_public_page/);
  assert.throws(() => publicPage('zz', 'about'), /unknown_public_page/);
});

test('each canonical has a complete reciprocal language cluster for the same document, including itself', () => {
  for (const page of PUBLIC_PAGES) {
    const html = plan.files[page.file], expectedUrl = new URL(page.path, publicUrl).href;
    assert.equal((head(html).match(/rel="canonical"/g) || []).length, 1, page.file);
    assert.ok(head(html).includes(`<link rel="canonical" href="${expectedUrl}">`), page.file);
    const alternates = new Map([...head(html).matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(match => [match[1], match[2]]));
    assert.equal(alternates.size, 13, page.file);
    for (const language of PUBLIC_LANGUAGES) {
      const peer = publicPage(language.id, page.kind), peerUrl = new URL(peer.path, publicUrl).href;
      assert.equal(alternates.get(language.lang), peerUrl, page.file + ':' + language.id);
      const ownLanguage = PUBLIC_LANGUAGES.find(item => item.id === page.language).lang;
      assert.ok(head(plan.files[peer.file]).includes(`hreflang="${ownLanguage}" href="${expectedUrl}"`), peer.file);
    }
    assert.equal(alternates.get('x-default'), new URL(publicPage('ru', page.kind).path, publicUrl).href);
  }
  assert.doesNotMatch(head(plan.files['index.html']), /hreflang=/, 'one JavaScript UI URL must not claim twelve separate documents');
  const locations = [...plan.files['sitemap.xml'].matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(locations, [publicUrl, ...PUBLIC_PAGES.map(page => new URL(page.path, publicUrl).href)]);
  assert.doesNotMatch(plan.files['sitemap.xml'], /lastmod|priority|\?lang=|\/ru\//);
});

test('all translations have substantive static content and metadata that describe visible content', () => {
  const titles = new Set(), descriptions = new Set();
  for (const page of PUBLIC_PAGES) {
    const html = plan.files[page.file], catalog = catalogs[page.language], text = catalog[page.kind];
    const language = PUBLIC_LANGUAGES.find(item => item.id === page.language);
    assert.ok(html.includes(`<html lang="${language.lang}" dir="${language.dir}">`));
    assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1, page.file);
    assert.ok(html.includes(`<h1>${escapeHtml(text.heading)}</h1>`), page.file);
    assert.ok(head(html).includes(`<title>${escapeHtml(text.title)}</title>`), page.file);
    assert.ok(head(html).includes(`name="description" content="${escapeHtml(text.description)}"`), page.file);
    assert.ok(head(html).includes(`property="og:locale" content="${language.locale}"`), page.file);
    titles.add(text.title); descriptions.add(text.description);
    const body = html.match(/<main[^>]*>([\s\S]*?)<\/main>/)[1];
    // Completeness is checked by sections and full text, not a Latin word/character quota for CJK.
    const sectionIds = [...body.matchAll(/<section id="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(sectionIds, page.kind === 'about' ? ['roles', 'problems', 'audience', 'tools', 'knowledge', 'storage', 'reuse'] : ['steps', 'example', 'verdict', 'result']);
    for (const row of page.kind === 'about' ? [...text.roles, ...text.problems] : text.steps) {
      for (const detail of row) assert.ok(body.includes(escapeHtml(detail)), page.file + ' contains each translated explanation');
    }
    for (const key of page.kind === 'about' ? ['intro', 'audience', 'tools', 'knowledge', 'boundary', 'storage', 'analytics', 'reuse', 'compatibility'] : ['intro', 'example', 'verdict', 'integrity', 'result', 'limits']) {
      assert.ok(body.includes(escapeHtml(text[key])), page.file + ':' + key);
      if (page.language !== 'ru') assert.notEqual(text[key], catalogs.ru[page.kind][key], page.file + ' is not a Russian placeholder');
      if (!['ru', 'en'].includes(page.language)) assert.notEqual(text[key], catalogs.en[page.kind][key], page.file + ' is not an English placeholder');
    }
  }
  assert.equal(titles.size, 24); assert.equal(descriptions.size, 24);
});

test('JSON-LD matches visible headings, breadcrumbs and language; it invents no ratings or executable capability', () => {
  for (const page of PUBLIC_PAGES) {
    const html = plan.files[page.file], schema = jsonLd(html), text = catalogs[page.language];
    const [document, breadcrumb] = schema['@graph'];
    assert.equal(document.url, new URL(page.path, publicUrl).href);
    assert.equal(document.name, text[page.kind].heading);
    assert.equal(document.description, text[page.kind].description);
    assert.equal(document.inLanguage, PUBLIC_LANGUAGES.find(item => item.id === page.language).lang);
    assert.equal(document['@type'], page.kind === 'about' ? 'AboutPage' : 'WebPage');
    assert.deepEqual(breadcrumb.itemListElement.map(item => item.name), [text.shared.lab, text.shared[page.kind]]);
    assert.equal((html.match(/<script\b/g) || []).length, 1, page.file);
    assert.ok(html.includes("script-src 'none'")); assert.ok(html.includes("connect-src 'none'"));
    assert.doesNotMatch(html, /aggregateRating|ratingValue|reviewCount|priceCurrency|<iframe\b|<form\b|\son\w+=/i);
  }
  const schema = JSON.parse(plan.files['index.html'].match(/<script type="application\/ld\+json" id="athenos-site-schema">([\s\S]*?)<\/script>/)[1]);
  assert.equal(schema['@type'], 'WebSite'); assert.equal(schema.url, publicUrl);
  assert.deepEqual(schema.inLanguage, PUBLIC_LANGUAGES.map(item => item.lang));
  assert.equal(schema.aggregateRating, undefined); assert.equal(schema.potentialAction, undefined);
});

test('every ordinary navigation, download and local fragment resolves without a redirect or language switch script', () => {
  const known = new Set([publicUrl, ...PUBLIC_PAGES.map(page => new URL(page.path, publicUrl).href), ...['AthenOS_Source.zip', 'DEVELOPMENT.md', 'LICENSE.txt'].map(file => new URL(file, publicUrl).href)]);
  for (const page of PUBLIC_PAGES) {
    const html = plan.files[page.file], url = new URL(page.path, publicUrl);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, page.file + ' has unique fragment targets');
    for (const match of html.matchAll(/<a\b[^>]*href="([^"]+)"/g)) {
      const href = match[1];
      if (href.startsWith('#')) { assert.ok(ids.includes(href.slice(1)), page.file + ':' + href); continue; }
      const target = new URL(href, url);
      assert.equal(target.origin, url.origin, page.file + ':' + href);
      if (target.search) { assert.equal(target.search, '?lang=' + page.language); target.search = ''; }
      assert.ok(known.has(target.href), page.file + ':' + target.href);
    }
    const navigation = html.match(/<nav class="language-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
    assert.equal((navigation.match(/<a /g) || []).length, 12, page.file);
    assert.equal((navigation.match(/aria-current="page"/g) || []).length, 1, page.file);
  }
});

test('catalog text cannot break out of HTML attributes, body text or inert JSON-LD', () => {
  const malicious = structuredClone(catalogs.en), payload = '</script><img src=x onerror=alert(1)>" & \u2028';
  malicious.about.heading = payload; malicious.about.description = payload; malicious.shared.lab = payload;
  const html = renderPublicPage(publicPage('en', 'about'), malicious, normalizePublicBase(publicUrl));
  assert.equal((html.match(/<script\b/g) || []).length, 1);
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
  assert.doesNotMatch(html, /<img src=x/);
  assert.ok(html.includes(escapeHtml(payload)));
  assert.equal(jsonLd(html)['@graph'][0].name, payload);
  assert.equal(jsonLd(html)['@graph'][1].itemListElement[0].name, payload);
});

test('missing languages, partial translations and malformed rows fail before generation', () => {
  const missing = { ...catalogs }; delete missing.ar;
  assert.throws(() => renderPublicPages(missing, { publicUrl }), /content_languages/);
  const extra = structuredClone(catalogs.en); extra.about.hidden = 'unreviewed';
  assert.throws(() => validatePublicContent(extra), /content_keys:about/);
  const empty = structuredClone(catalogs.en); empty.guide.integrity = '  ';
  assert.throws(() => validatePublicContent(empty), /content_text:integrity/);
  const rows = structuredClone(catalogs.en); rows.guide.steps.pop();
  assert.throws(() => validatePublicContent(rows), /content_rows:steps/);
});

test('builder dry-run leaves an empty target untouched; actual output is read back for all twenty-four pages', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'halab-multilingual-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const messages = [], args = ['--directory', directory, '--public-url', publicUrl];
  await buildPublicPages([...args, '--dry-run'], message => messages.push(JSON.parse(message)));
  assert.deepEqual(await readdir(directory), []);
  assert.equal(messages[0].written, false); assert.equal(messages[0].network_performed, false);
  await buildPublicPages(args, message => messages.push(JSON.parse(message)));
  assert.equal(messages[1].readback_confirmed, true); assert.equal(messages[1].published, false);
  assert.equal(messages[1].files.length, 24);
  for (const [file, contents] of Object.entries(rendered.files)) assert.equal(await readFile(join(directory, file), 'utf8'), contents, file);
});

test('builder rejects a symlinked language directory before replacing any document', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'halab-multilingual-link-'));
  const outside = await mkdtemp(join(tmpdir(), 'halab-multilingual-outside-'));
  t.after(() => Promise.all([rm(directory, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));
  await writeFile(join(outside, 'preserve.txt'), 'original');
  await symlink(outside, join(directory, 'en'));
  await assert.rejects(buildPublicPages(['--directory', directory, '--public-url', publicUrl], () => {}), /output_directory/);
  assert.deepEqual(await readdir(directory), ['en']);
  assert.deepEqual(await readdir(outside), ['preserve.txt']);
  assert.equal(await readFile(join(outside, 'preserve.txt'), 'utf8'), 'original');
});

test('a symlink in the supplied destination parent path is rejected before generation', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'halab-multilingual-parent-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'real', 'dist'), { recursive: true });
  await symlink(join(directory, 'real'), join(directory, 'alias'));
  await assert.rejects(buildPublicPages(['--directory', join(directory, 'alias', 'dist'), '--public-url', publicUrl], () => {}), /output_directory/);
  assert.deepEqual(await readdir(join(directory, 'real', 'dist')), []);
});

test('checked-in public documents reproduce from their reviewed catalogs and configured public address', async () => {
  const currentUrl = application.match(/<meta name="athenos-public-url" content="([^"]+)">/)[1];
  const githubUrl = application.match(/<meta name="athenos-github-url" content="([^"]*)">/)[1];
  const current = renderPublicPages(catalogs, { publicUrl: currentUrl });
  const expected = planPublicSite({ 'index.html': application, ...current.files }, { publicUrl: currentUrl, githubUrl });
  for (const page of PUBLIC_PAGES) {
    const actual = await readFile(new URL('../dist/' + page.file, import.meta.url), 'utf8');
    assert.equal(actual, expected.files[page.file], page.file);
  }
});
