import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SCENARIOS, SCENARIO_IDS, DISCOVERY_LANGUAGES, discoveryPath, evaluateDiscoveryMask } from '../scripts/discovery-data.mjs';
import { renderDiscoveryFiles, validateDiscoveryContent, buildDiscovery } from '../scripts/build-discovery.mjs';
import { escapeHtml } from '../scripts/build-public-pages.mjs';

const publicUrl = 'https://halab.example.org/lab/';
const plan = renderDiscoveryFiles({ publicUrl });
const schema = html => JSON.parse(html.match(/<script type="application\/ld\+json" id="discovery-schema">([\s\S]*?)<\/script>/)[1]);
const moduleFrom = text => import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'));

test('five bilingual scenarios have three specific conditions and explicit synthetic limits', () => {
  assert.deepEqual(SCENARIO_IDS, ['lost-condition', 'missing-evidence', 'scope-permissions', 'changed-version', 'blocked-handoff']);
  assert.equal(validateDiscoveryContent().length, 5);
  for (const scenario of SCENARIOS) {
    assert.equal(scenario.revision, 'v1'); assert.equal(scenario.correctMask, 7);
    assert.notEqual(scenario.ru.answer, scenario.en.answer);
    for (const lang of DISCOVERY_LANGUAGES) {
      assert.equal(scenario[lang].criteria.length, 3); assert.equal(scenario[lang].reasons.length, 3);
      assert.ok(scenario[lang].badResult.trim()); assert.ok(scenario[lang].correctResult.trim());
      assert.match(scenario[lang].limitations.join(' '), lang === 'ru' ? /учеб|синтетичес|вымышлен/ : /learning|synthetic|fictional/);
    }
  }
  const invalid = structuredClone(SCENARIOS); invalid[0].en.criteria.pop();
  assert.throws(() => validateDiscoveryContent(invalid), /discovery_three_conditions/);
});

test('all eight masks have deterministic outcomes and only unselected-condition reasons', () => {
  for (const scenario of SCENARIOS) for (const lang of DISCOVERY_LANGUAGES) for (let mask = 0; mask <= 7; mask++) {
    const result = evaluateDiscoveryMask(scenario.id, mask, lang);
    const missing = [0, 1, 2].filter(index => !(mask & (1 << index)));
    assert.equal(result.status, mask === 7 ? 'pass' : 'needs_work');
    assert.equal(result.passed, 3 - missing.length); assert.equal(result.total, 3);
    assert.deepEqual(result.reasons, missing.map(index => scenario[lang].reasons[index]));
    assert.equal(discoveryPath(scenario.id, lang, mask), `${lang === 'en' ? 'en/' : ''}results/${scenario.id}/v1/${mask}/`);
  }
  for (const mask of [-1, 8, 1.5, '7', null, NaN, Infinity, {}, '0?text=private']) {
    assert.throws(() => evaluateDiscoveryMask('lost-condition', mask), /invalid_discovery_mask/);
  }
  for (const id of ['../private', '__proto__', 'lost-condition?text=private', 'unknown']) {
    assert.throws(() => discoveryPath(id), /unknown_discovery_scenario/);
  }
  assert.throws(() => discoveryPath('lost-condition', 'zz'), /unknown_discovery_language/);
});

test('102 complete HTML pages include readable content, correct controls, and truthful schema', () => {
  assert.equal(plan.html_pages, 102);
  for (const scenario of SCENARIOS) for (const lang of DISCOVERY_LANGUAGES) {
    const path = discoveryPath(scenario.id, lang), html = plan.files[path + 'index.html'];
    const t = scenario[lang];
    for (const text of [t.question, t.answer, t.problem, t.badResult, t.correctResult, ...t.roles, ...t.input, ...t.criteria, ...t.limitations]) {
      assert.ok(html.includes(escapeHtml(text)), `${path}: ${text.slice(0, 40)}`);
    }
    assert.match(html, /connect-src 'none'/);
    assert.match(html, /script-src 'self'/);
    assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1);
    assert.equal((html.match(/type="checkbox" name="criterion"/g) || []).length, 3);
    assert.doesNotMatch(html, /<textarea\b|type="(?:text|email|password)"|aggregateRating|ratingValue|priceCurrency|VideoObject/);
    assert.equal(schema(html)['@graph'][0].mainEntity.acceptedAnswer.text, t.answer);
    assert.equal(schema(html)['@graph'][0].url, new URL(path, publicUrl).href);
    for (const mask of [0, 1, 3, 7]) {
      const resultHtml = plan.files[discoveryPath(scenario.id, lang, mask) + 'index.html'];
      assert.equal((resultHtml.match(/<input[^>]* checked>/g) || []).length, evaluateDiscoveryMask(scenario.id, mask).passed);
      assert.equal((resultHtml.match(/<input[^>]* disabled(?: checked)?>/g) || []).length, 3, 'published snapshot choices are immutable without JavaScript too');
      assert.doesNotMatch(resultHtml, /data-action="(?:check|restore-local)"/);
      assert.ok(resultHtml.includes(`data-mask="${mask}"`));
      assert.match(resultHtml, lang === 'ru' ? /Учебный (?:PASS|NEEDS_WORK)/ : /Learning (?:PASS|NEEDS_WORK)/);
      assert.match(resultHtml, lang === 'ru' ? /Они не подтверждают работу агента/ : /They do not confirm agent activity/);
    }
  }
});

test('only catalogs, scenarios, and curated masks 0 and 7 are indexed; canonical and language links preserve deployment prefix', async () => {
  assert.equal(plan.urls.length, 32); assert.equal(new Set(plan.urls).size, 32);
  const sitemapUrls = [...plan.files['discovery-sitemap.xml'].matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(sitemapUrls, plan.urls);
  const manifest = await moduleFrom(plan.files['discovery-manifest.mjs']);
  assert.deepEqual(manifest.DISCOVERY_URLS, plan.indexPaths);
  assert.deepEqual(manifest.DISCOVERY_INDEX_PATHS, plan.indexPaths);
  for (const file of Object.keys(plan.files)) assert.ok(manifest.DISCOVERY_FILES.includes(file), file);
  assert.ok(manifest.DISCOVERY_FILES.includes('discovery.mjs')); assert.ok(manifest.DISCOVERY_FILES.includes('discovery.css'));
  for (const [file, html] of Object.entries(plan.files).filter(([file]) => file.endsWith('.html'))) {
    const path = file.slice(0, -'index.html'.length), indexed = plan.indexPaths.includes(path);
    assert.equal(html.includes('name="robots" content="index,follow"'), indexed, file);
    assert.equal(html.includes('name="robots" content="noindex,follow"'), !indexed, file);
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1, file);
    const canonical = html.match(/rel="canonical" href="([^"]+)"/)[1];
    assert.ok(canonical.startsWith(publicUrl), file);
    assert.match(html, /data-base-url="https:\/\/halab\.example\.org\/lab\/"/);
    const alternates = [...html.matchAll(/hreflang="(?:ru|en|x-default)" href="([^"]+)"/g)].map(match => match[1]);
    assert.equal(alternates.length, 3, file);
    for (const url of alternates) assert.ok(plan.files[new URL(url).pathname.replace('/lab/', '') + 'index.html'], url);
    if (path.includes('/v1/')) assert.equal(canonical, new URL(path, publicUrl).href);
    const previewUrl = new URL(path, 'https://preview.example.net/lab/');
    for (const match of html.matchAll(/<(?:a|script)\b[^>]*(?:href|src)="([^"]+)"/g)) {
      assert.equal(new URL(match[1], previewUrl).origin, previewUrl.origin, file + ': preview navigation and scripts stay on the current origin');
    }
    for (const match of html.matchAll(/<link rel="(?:stylesheet|icon)" href="([^"]+)"/g)) {
      assert.equal(new URL(match[1], previewUrl).origin, previewUrl.origin, file + ': same-origin assets respect CSP');
    }
  }
  assert.doesNotMatch(plan.files['discovery-sitemap.xml'], /\/embed\/|\/v1\/[1-6]\/|lastmod|priority/);
});

test('inert content cannot escape HTML, metadata, or JSON-LD', () => {
  const scenarios = structuredClone(SCENARIOS), attack = '</script><img src=x onerror=alert(1)>" & \u2028';
  Object.assign(scenarios[0].en, { title: attack, question: attack, answer: attack, problem: attack });
  scenarios[0].en.criteria[0] = attack;
  const generated = renderDiscoveryFiles({ publicUrl, scenarios });
  for (const file of ['en/scenarios/lost-condition/index.html', 'en/results/lost-condition/v1/7/index.html', 'en/embed/lost-condition/index.html']) {
    const html = generated.files[file];
    assert.equal((html.match(/<script\b/g) || []).length, 2);
    assert.equal((html.match(/<\/script>/g) || []).length, 2);
    assert.doesNotMatch(html, /<img src=x/);
    assert.ok(html.includes(escapeHtml(attack)));
    assert.equal(schema(html)['@graph'][0].mainEntity.acceptedAnswer.text, attack);
  }
});

test('portable context and browser data preserve exact criteria and carry no external-verification claim', async () => {
  const runtime = await moduleFrom(plan.files['discovery-data.mjs']);
  assert.deepEqual(runtime.SCENARIOS, SCENARIOS);
  for (const scenario of SCENARIOS) for (const lang of DISCOVERY_LANGUAGES) {
    const context = JSON.parse(plan.files[`knowledge/${scenario.id}.${lang}.json`]);
    assert.equal(context.synthetic, true); assert.equal(context.rule.verifies_external_actions, false);
    assert.equal(context.revision, 'v1'); assert.equal(context.rule.pass_mask, 7);
    assert.deepEqual(context.criteria, scenario[lang].criteria);
    const markdown = plan.files[`knowledge/${scenario.id}.${lang}.md`];
    for (const criterion of scenario[lang].criteria) assert.ok(markdown.includes(criterion));
    for (let mask = 0; mask <= 7; mask++) assert.deepEqual(runtime.evaluateDiscoveryMask(scenario.id, mask, lang), evaluateDiscoveryMask(scenario.id, mask, lang));
  }
  assert.equal((plan.files['discovery-feed.xml'].match(/<item>/g) || []).length, 10);
  assert.doesNotMatch(plan.files['discovery-feed.xml'], /<pubDate>|<lastBuildDate>/, 'do not invent publication dates for an unpublished build');
});

test('dry-run is unchanged and generated files are read back from the requested destination', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'halab-discovery-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const messages = [], args = ['--directory', directory, '--public-url', publicUrl];
  await buildDiscovery([...args, '--dry-run'], message => messages.push(JSON.parse(message)));
  assert.deepEqual(await readdir(directory), []); assert.equal(messages[0].written, false);
  await buildDiscovery(args, message => messages.push(JSON.parse(message)));
  assert.equal(messages[1].readback_confirmed, true); assert.equal(messages[1].network_performed, false); assert.equal(messages[1].published, false);
  assert.equal(messages[1].html_pages, 102); assert.equal(messages[1].indexable_urls, 32);
  for (const [file, content] of Object.entries(plan.files)) assert.equal(await readFile(join(directory, file), 'utf8'), content, file);
});
