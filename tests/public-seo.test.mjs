import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm, symlink, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configurePublicSite, planPublicSite } from '../scripts/configure-public-site.mjs';
import { UI_SOURCE, UI_CATALOGS } from '../dist/locales.mjs';
import { PUBLIC_PAGES } from '../scripts/public-pages.mjs';

const source = Object.fromEntries(await Promise.all(['index.html', ...PUBLIC_PAGES.map(page => page.file)].map(async file => [file, await readFile(new URL('../dist/' + file, import.meta.url), 'utf8')])));

test('one distinct canonical per page, root image and twenty-five discoverable URLs', () => {
  const plan = planPublicSite(source, { publicUrl: 'https://halab.example.org' });
  assert.equal(plan.urls.length, 25);
  assert.deepEqual(plan.urls.slice(0, 3), ['https://halab.example.org/', 'https://halab.example.org/about/', 'https://halab.example.org/guide/']);
  for (const [file, url] of Object.entries({ 'index.html': plan.urls[0], 'about/index.html': plan.urls[1], 'guide/index.html': plan.urls[2] })) {
    const html = plan.files[file];
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.ok(html.includes('property="og:image" content="https://halab.example.org/athenos-mark.png"'));
  }
  assert.equal((plan.files['sitemap.xml'].match(/<loc>/g) || []).length, 25);
  assert.ok(plan.files['robots.txt'].includes('Sitemap: https://halab.example.org/sitemap.xml'));
});

test('nested deployment prefix and index URL remain consistent', () => {
  const plan = planPublicSite(source, { publicUrl: 'https://halab.example.org/lab/index.html' });
  assert.equal(plan.public_url, 'https://halab.example.org/lab/');
  assert.equal(plan.urls[1], 'https://halab.example.org/lab/about/');
  assert.equal(plan.image_url, 'https://halab.example.org/lab/athenos-mark.png');
});

test('configuration is idempotent and preserves application and CSP', () => {
  const first = planPublicSite(source, { publicUrl: 'https://halab.example.org/' });
  const second = planPublicSite(first.files, { publicUrl: 'https://halab.example.org/' });
  assert.deepEqual(first.files, second.files);
  assert.ok(second.files['index.html'].includes('src="./app.mjs"'));
  assert.ok(second.files['index.html'].includes("connect-src 'none'"));
  assert.ok(second.files['index.html'].includes('href="./guide/"'));
});

test('private, query-bearing, and unrelated HTML page addresses are rejected', () => {
  for (const publicUrl of ['http://halab.example.org/', 'https://localhost/', 'https://halab.example.org/?token=test', 'https://halab.example.org/preview/', 'https://halab.example.org/other.html']) {
    assert.throws(() => planPublicSite(source, { publicUrl }));
  }
});

test('public documents contain useful text without JavaScript and keep explicit demo limits', () => {
  for (const file of ['about/index.html', 'guide/index.html']) {
    const html = source[file];
    assert.match(html, /<html lang="ru" dir="ltr">/);
    assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1);
    assert.ok(html.includes("script-src 'none'"));
    assert.ok(html.includes("connect-src 'none'"));
    assert.equal((html.match(/<script\b/g) || []).length, 1);
    assert.match(html, /<script type="application\/ld\+json" id="athenos-public-schema">/);
    assert.doesNotMatch(html, /<form\b|<input\b|<iframe\b/i);
    assert.match(html, /href="\.\.\/"/);
    assert.match(html, /учебн|Учебн/);
    assert.doesNotMatch(html, /aggregateRating|ratingValue/);
  }
  assert.match(source['about/index.html'], /настоящий аккаунт/);
  assert.match(source['about/index.html'], /Apple Silicon/);
  assert.match(source['guide/index.html'], /контрольной суммой может содержать FAIL/);
});

test('two public documentation labels are available in all twelve UI languages', () => {
  assert.equal(Object.keys(UI_CATALOGS).length, 12);
  for (const label of ['О HaLab', 'Руководство']) {
    const id = UI_SOURCE[label];
    assert.ok(id);
    for (const catalog of Object.values(UI_CATALOGS)) assert.ok(catalog[id]?.trim());
  }
});

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'halab-seo-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [file, html] of Object.entries(source)) {
    const target = join(directory, file);
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, html);
  }
  return directory;
}

test('CLI dry-run changes no files; configured output is read back and idempotent', async t => {
  const directory = await fixture(t), messages = [];
  await configurePublicSite(['--directory', directory, '--public-url', 'https://halab.example.org/', '--dry-run'], message => messages.push(JSON.parse(message)));
  assert.equal(messages[0].written, false);
  for (const [file, html] of Object.entries(source)) assert.equal(await readFile(join(directory, file), 'utf8'), html);
  assert.equal((await readdir(directory)).includes('robots.txt'), false);
  const args = ['--directory', directory, '--public-url', 'https://halab.example.org/'];
  await configurePublicSite(args, message => messages.push(JSON.parse(message)));
  assert.equal(messages[1].readback_confirmed, true);
  assert.equal(messages[1].published, false);
  const expected = planPublicSite(source, { publicUrl: 'https://halab.example.org/' });
  for (const [file, text] of Object.entries(expected.files)) assert.equal(await readFile(join(directory, file), 'utf8'), text);
  await configurePublicSite(args, () => {});
  for (const [file, text] of Object.entries(expected.files)) assert.equal(await readFile(join(directory, file), 'utf8'), text);
});

test('a symlinked output is rejected before any source page is replaced', async t => {
  const directory = await fixture(t);
  await writeFile(join(directory, 'protected.txt'), 'untouched');
  await symlink(join(directory, 'protected.txt'), join(directory, 'robots.txt'));
  await assert.rejects(configurePublicSite(['--directory', directory, '--public-url', 'https://halab.example.org/'], () => {}), /output_file/);
  assert.equal(await readFile(join(directory, 'protected.txt'), 'utf8'), 'untouched');
  for (const [file, html] of Object.entries(source)) assert.equal(await readFile(join(directory, file), 'utf8'), html);
  assert.equal((await readdir(directory)).some(file => file.endsWith('.tmp')), false);
});

test('symlinked document directories and duplicate arguments fail closed', async t => {
  const directory = await fixture(t);
  await rm(join(directory, 'about'), { recursive: true });
  await symlink(join(directory, 'guide'), join(directory, 'about'));
  await assert.rejects(configurePublicSite(['--directory', directory, '--public-url', 'https://halab.example.org/', '--dry-run'], () => {}), /output_directory/);
  await assert.rejects(configurePublicSite(['--public-url', 'https://halab.example.org/', '--public-url', 'https://other.example.org/'], () => {}), /duplicate_option/);
});
