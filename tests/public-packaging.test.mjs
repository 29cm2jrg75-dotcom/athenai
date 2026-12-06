import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import { dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { collectPublicSourceFiles, packageSource } from '../scripts/package-source.mjs';
import { createOfflinePublicGuide, markOfflinePublicLinks, packagePortable, resolveOfflinePublicGuide } from '../scripts/package-portable.mjs';
import { PUBLIC_LANGUAGES, PUBLIC_PAGES } from '../scripts/public-pages.mjs';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'athenos-public-package-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of ['dist', 'i18n', 'scripts', 'tests', 'server', 'docs', 'public-data']) {
    await cp(join(project, name), join(root, name), {
      recursive: true,
      filter: source => !['dist/AthenOS_Source.zip', 'docs/INCIDENTS.md'].includes(relative(project, source).replaceAll('\\', '/')),
    });
  }
  for (const name of ['package.json', '.gitignore', 'README.md', 'README.en.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE']) await cp(join(project, name), join(root, name));
  await mkdir(join(root, '.github/workflows'), { recursive: true });
  await cp(join(project, '.github/workflows/ci.yml'), join(root, '.github/workflows/ci.yml'));
  return root;
}

// Read the archive independently of its writer, including the actual member bodies.
function unzipLocalFiles(bytes) {
  const entries = new Map();
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const method = bytes.readUInt16LE(offset + 8);
    const size = bytes.readUInt32LE(offset + 18);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const extraLength = bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
    const bodyOffset = offset + 30 + nameLength + extraLength;
    assert.equal(method, 8);
    assert.ok(!entries.has(name), 'ZIP entries must be unique');
    entries.set(name, inflateRawSync(bytes.subarray(bodyOffset, bodyOffset + size)));
    offset = bodyOffset + size;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  return entries;
}

test('public ZIP retains SEO pages and excludes private and unlisted trees', async t => {
  const root = await fixture(t);
  const privateMarker = ['synthetic-private-fixture', 'do-not-publish'].join(':');
  await mkdir(join(root, '.openai'), { recursive: true });
  await mkdir(join(root, 'server/data'), { recursive: true });
  await mkdir(join(root, 'dist/unlisted'), { recursive: true });
  for (const name of ['.env', '.openai/hosting.json', 'docs/INCIDENTS.md', 'server/data/sessions.sqlite', 'dist/.private.md', 'dist/unlisted/notes.md']) {
    await writeFile(join(root, name), privateMarker);
  }
  const result = await packageSource({ root });
  const bytes = await readFile(join(root, 'dist/AthenOS_Source.zip'));
  assert.deepEqual(bytes, await readFile(join(root, 'releases/AthenOS_Handoff_Lab_Source.zip')));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), result.sha256);
  const entries = unzipLocalFiles(bytes);
  assert.equal(entries.size, result.files);
  for (const name of [...PUBLIC_PAGES.map(page=>'dist/'+page.file), 'dist/public.css', 'dist/robots.txt', 'dist/sitemap.xml', 'docs/SEO_PUBLICATION.md', 'docs/PUBLIC_DISTRIBUTION.md', 'README.en.md', 'CONTRIBUTING.md', 'SECURITY.md', 'public-data/AthenOS_Public_Dataset.json', 'public-data/manifest.json']) {
    assert.deepEqual(entries.get(name), await readFile(join(root, name)), name);
  }
  for (const name of ['.env', '.openai/hosting.json', 'docs/INCIDENTS.md', 'server/data/sessions.sqlite', 'dist/.private.md', 'dist/unlisted/notes.md']) assert.ok(!entries.has(name), name);
  assert.deepEqual(JSON.parse(entries.get('.openai/hosting.example.json')), { static: { directory: 'dist' } });
  for (const value of entries.values()) assert.ok(!value.includes(Buffer.from(privateMarker)));
});

test('source packaging rejects symlinks in an explicitly published page', async t => {
  const root = await fixture(t);
  const selected = join(root, 'dist/about/index.html');
  await writeFile(join(root, 'synthetic-private.txt'), 'do-not-publish');
  await rm(selected);
  await symlink('../../synthetic-private.txt', selected);
  await assert.rejects(collectPublicSourceFiles(root), /Unsafe source entry/);
});

test('source packaging rejects symlinked public-page parents', async t => {
  const root = await fixture(t);
  await mkdir(join(root, 'synthetic-private'), { recursive: true });
  await writeFile(join(root, 'synthetic-private/index.html'), 'do-not-publish');
  await rm(join(root, 'dist/guide'), { recursive: true });
  await symlink('../synthetic-private', join(root, 'dist/guide'));
  await assert.rejects(collectPublicSourceFiles(root), /Unsafe source entry/);
});

const guideInputs = {
  pages: [
    {...PUBLIC_PAGES.find(page=>page.language==='ru'&&page.kind==='about'),html:'<main><h1>О лаборатории</h1><h2>Возможности</h2><a href="../">Лаборатория</a><a href="../guide/">Руководство</a><a href="../AthenOS_Source.zip">Код</a><a href="../LICENSE.txt">Лицензия</a><a href="../DEVELOPMENT.md">Разработка</a></main>'},
    {...PUBLIC_PAGES.find(page=>page.language==='ru'&&page.kind==='guide'),html:'<main><h1>Первый сценарий</h1><a href="../about/">О лаборатории</a></main>'},
  ],
  catalogs:{ru:{shared:{offlineTitle:'Автономная справка',offlineReturnTitle:'Вернуться к лаборатории',offlineReturnHint:'Лаборатория остаётся в исходной вкладке.',about:'О HaLab',guide:'Руководство',language:'Язык',footer:'Синтетическое демо.'}}},
  css: 'body{background:#080e0b;color:#e0eee4}',
  brandData: 'data:image/png;base64,AA==',
};

test('offline guide preserves content and downloads with local navigation and restricted CSP', () => {
  const template = createOfflinePublicGuide(guideInputs);
  assert.ok(template.includes('id="ru-about"') && template.includes('id="ru-guide"'));
  assert.ok(template.includes('<h2>О лаборатории</h2><h3>Возможности</h3>'));
  assert.ok(template.includes('href="#offline-return-ru-about"'));
  assert.ok(template.includes('Лаборатория остаётся в исходной вкладке'));
  assert.ok(template.includes('download="AthenOS_Source.zip"'));
  assert.ok(template.includes("script-src 'none'") && template.includes("connect-src 'none'"));
  assert.ok(!template.includes('href="../') && !template.includes('src="../'));
  const style = template.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.ok(template.includes("style-src 'sha256-" + createHash('sha256').update(style).digest('base64') + "'"));
  assert.ok(!template.includes(guideInputs.brandData), 'The existing large logo is reused at runtime');
  const resolved = resolveOfflinePublicGuide(template, {
    source: 'blob:fixture-source', license: 'blob:fixture-license', development: 'blob:fixture-development', brand: guideInputs.brandData,
  });
  assert.ok(!resolved.includes('__ATHENOS_OFFLINE_ASSET_'));
  assert.ok(resolved.includes('href="blob:fixture-source"') && resolved.includes('src="' + guideInputs.brandData + '"'));
});

test('offline guides fail closed for unpackaged assets and active content', () => {
  for (const aboutHtml of [
    '<main><img src="https://assets.example.org/pixel.png"></main>',
    '<main><a href="../unlisted/">Missing local page</a></main>',
    '<main><a href="javascript:alert(1)">Unsafe</a></main>',
    '<main><script>void 0</script></main>',
    '<main><a href="../" onclick="void 0">Inline handler</a></main>',
  ]) assert.throws(() => createOfflinePublicGuide({ ...guideInputs, pages:[{...guideInputs.pages[0],html:aboutHtml},guideInputs.pages[1]] }));
  assert.throws(() => createOfflinePublicGuide({ ...guideInputs, css: '@import "https://assets.example.org/style.css";' }));
  assert.throws(() => resolveOfflinePublicGuide('__ATHENOS_OFFLINE_ASSET_source__', { source: 'https://files.example.org/source.zip' }));
  assert.throws(() => resolveOfflinePublicGuide('__ATHENOS_OFFLINE_ASSET_source__', {}));
});

test('portable entry marks both static document links without replacing application routes', () => {
  const html = '<a href="./about/">О HaLab</a><a href="./guide/">Руководство</a><a href="#tasks">Задачи</a>';
  const result = markOfflinePublicLinks(html);
  assert.ok(result.includes('data-offline-document="about"') && result.includes('data-offline-document="guide"'));
  assert.ok(result.includes('href="#tasks"'));
  assert.ok(!result.includes('href="./'));
  assert.throws(() => markOfflinePublicLinks('<a href="./about/">Only one page</a>'));
});

test('complete portable package carries the new guide and permits its inherited style hash', async t => {
  const root = await fixture(t);
  await packageSource({ root });
  const result = await packagePortable({ sourceRoot: root });
  const html = await readFile(result.output, 'utf8');
  assert.deepEqual(result.offline_public_documents, PUBLIC_PAGES.map(page=>page.language+'-'+page.kind));
  assert.ok(!html.includes('id="athenos-site-schema"'));
  assert.equal(createHash('sha256').update(html).digest('hex'), result.sha256);
  const policy = html.match(/http-equiv="Content-Security-Policy"[^>]*content="([^"]*)"/)[1];
  assert.ok(policy.includes("connect-src 'none'"));
  assert.ok(policy.includes("'sha256-" + result.csp_style_sha256 + "'"));
  assert.ok(policy.includes("'sha256-" + result.csp_guide_style_sha256 + "'"));
  assert.ok(html.includes('data-offline-document="about"'));
  assert.ok(html.includes('data-offline-document="guide"'));
  assert.ok(html.includes("link.target='_blank';link.rel='noopener noreferrer'"));
  assert.ok(!html.includes('href="./about/"') && !html.includes('href="./guide/"'));

  // Execute the emitted bootstrap, not the source helper, with controlled DOM
  // adapters. This catches serialization/closure errors before the app starts.
  const script = html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i)[1];
  assert.ok(!/<\/body\b/i.test(script), 'Embedded document markup must not look like the outer document to live-reload injectors');
  // Reproduce the preview server's first-closing-body insertion. Previously
  // it injected inside the guide string and prematurely closed our module.
  const liveReload = '<script>console.log("Synthetic live reload fixture");</script>';
  const transformed = html.replace(/<\/body>/i, liveReload + '</body>');
  const servedModule = transformed.match(/<script\b[^>]*type="module"[^>]*>([\s\S]*?)<\/script>/i)[1];
  assert.equal(servedModule, script, 'A live-reload insertion must preserve the complete module and its CSP hash');
  const bootstrap = script.slice(0, script.indexOf('const Core'));
  assert.ok(bootstrap.includes('const OfflineAssets='));
  assert.ok(policy.includes("'sha256-" + createHash('sha256').update(script).digest('base64') + "'"));
  const brand = html.match(/<img\b[^>]*class="[^"]*brand-asset[^>]*>/)[0].match(/\bsrc="([^"]*)"/)[1];
  const links = [{ dataset: { offlineDocument: 'about', offlineLanguage:'ru' } }, { dataset: { offlineDocument: 'guide', offlineLanguage:'en' } }];
  const blobs = new Map(), revoked = [], handlers = new Map();
  let favicon;
  runInNewContext(bootstrap, {
    atob, Uint8Array, Blob,
    URL: {
      createObjectURL(blob) { const url = 'blob:https://halab.example.org/' + blobs.size; blobs.set(url, blob); return url; },
      revokeObjectURL(url) { revoked.push(url); },
    },
    document: {
      querySelector(selector) {
        if (selector === '.brand-asset') return { getAttribute: name => name === 'src' ? brand : null };
        if (selector === 'link[rel=icon]') return { setAttribute: (name, value) => { if (name === 'href') favicon = value; } };
        throw new Error('Unexpected bootstrap selector: ' + selector);
      },
      querySelectorAll(selector) { assert.equal(selector, 'a[data-offline-document]'); return links; },
    },
    window: { addEventListener(name, callback) { handlers.set(name, callback); } },
  }, { timeout: 10000 });
  assert.equal(favicon, brand);
  assert.equal(blobs.size, 7, 'Six embedded downloads and one combined guide');
  for (const [index, section] of ['ru-about', 'en-guide'].entries()) {
    assert.equal(links[index].href, 'blob:https://halab.example.org/6#' + section);
    assert.equal(links[index].target, '_blank');
    assert.equal(links[index].rel, 'noopener noreferrer');
  }
  const guide = await blobs.get('blob:https://halab.example.org/6').text();
  assert.ok(guide.includes('<body>') && guide.includes('</body>'), 'Escaped guide markup must round-trip to real HTML at runtime');
  assert.ok(guide.includes('href="blob:https://halab.example.org/0"'));
  assert.ok(guide.includes('src="' + brand + '"'));
  assert.ok(!guide.includes('__ATHENOS_OFFLINE_ASSET_'));
  for(const page of PUBLIC_PAGES)assert.ok(guide.includes('id="'+page.language+'-'+page.kind+'"'),page.file);
  for(const language of PUBLIC_LANGUAGES)assert.ok(guide.includes('lang="'+language.lang+'" dir="'+language.dir+'"'));
  const ids=[...guide.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]);
  assert.equal(new Set(ids).size,ids.length,'Translated content anchors must remain unique');
  for(const match of guide.matchAll(/\bhref="#([^"]+)"/g))assert.ok(ids.includes(match[1]),'Missing offline fragment: '+match[1]);
  handlers.get('pagehide')({ persisted: true });
  assert.deepEqual(revoked, []);
  handlers.get('pagehide')({ persisted: false });
  assert.deepEqual(revoked, [...blobs.keys()]);
});
