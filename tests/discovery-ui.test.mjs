import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {SCENARIOS, evaluateDiscoveryMask} from '../dist/discovery-data.mjs';
import {
  DISCOVERY_IDS, DISCOVERY_STORAGE_PREFIX, parseDiscoveryMask, discoveryResultUrl,
  discoveryRemixUrl, discoveryEmbedCode, createDiscoveryExport, discoveryMarkdown,
  saveDiscoverySelection, loadDiscoverySelection, discoveryInitialMask,
  discoveryReplayFrames, renderDiscoveryResult, initDiscovery,
} from '../dist/discovery.mjs';

const base = 'https://lab.example/project/';
test('all 80 public variants represent their exact selected synthetic conditions', () => {
  for (const id of DISCOVERY_IDS) for (const lang of ['ru', 'en']) for (let mask = 0; mask <= 7; mask++) {
    const exported = createDiscoveryExport(id, mask, lang, base);
    assert.equal(exported.synthetic, true);
    assert.equal(exported.status, mask === 7 ? 'pass' : 'needs_work');
    assert.equal(exported.criteria.filter(row => row.met).length + exported.reasons.length, 3);
    assert.equal(exported.result_url, `${base}${lang === 'en' ? 'en/' : ''}results/${id}/v1/${mask}/`);
    assert.equal(discoveryRemixUrl(id, mask, lang, base), `${base}${lang === 'en' ? 'en/' : ''}scenarios/${id}/?state=${mask}`);
    assert.deepEqual(evaluateDiscoveryMask(id, mask, lang).reasons, exported.reasons);
    assert.ok(discoveryMarkdown(exported, true).includes(exported.result_url));
  }
});

test('URLs cannot carry arbitrary text, traversal, extra states, or executable protocols', () => {
  for (const value of [-1, 8, 1.5, NaN, Infinity, null, {}, [], '7 ', '07', '1e0', '+1', '3&text=private', '<img>']) {
    assert.equal(parseDiscoveryMask(value), null);
    assert.throws(() => discoveryResultUrl('lost-condition', value, 'ru', base));
  }
  for (const id of ['../lost-condition', 'lost-condition/../', '<img src=x onerror=alert(1)>', '__proto__']) {
    assert.throws(() => discoveryResultUrl(id, 7, 'ru', base));
    assert.throws(() => discoveryEmbedCode(id, 'ru', base));
  }
  for (const origin of ['javascript:alert(1)', 'data:text/html,test', 'https://user:password@lab.example/', 'https://lab.example/?secret=1']) {
    assert.throws(() => discoveryResultUrl('lost-condition', 7, 'ru', origin));
  }
  assert.throws(() => createDiscoveryExport('lost-condition', 7, 'xx', base));
  assert.deepEqual(discoveryInitialMask({page: 'scenario', search: '?state=7&state=0'}), {mask: 0, invalid: true});
  assert.deepEqual(discoveryInitialMask({page: 'scenario', search: '?state=%3Cimg%3E'}), {mask: 0, invalid: true});
  assert.deepEqual(discoveryInitialMask({page: 'scenario', search: '?state=3&utm_source=test'}), {mask: 3, invalid: false});
  assert.deepEqual(discoveryInitialMask({page: 'result', pathMask: '2', search: '?state=7'}), {mask: 2, invalid: false}, 'a public result keeps its published state');
});

test('save confirms exact readback in its isolated key and restore rejects contaminated data', () => {
  const entries = new Map([['athenos.handoff.public-demo.v2', 'untouched']]);
  const log = [];
  const storage = {setItem(key, value) {log.push(['set', key]); entries.set(key, value);}, getItem(key) {log.push(['get', key]); return entries.get(key) ?? null;}};
  assert.equal(saveDiscoverySelection(storage, 'missing-evidence', 5).mask, 5);
  assert.deepEqual(log, [['set', DISCOVERY_STORAGE_PREFIX + 'missing-evidence'], ['get', DISCOVERY_STORAGE_PREFIX + 'missing-evidence']]);
  assert.equal(entries.get('athenos.handoff.public-demo.v2'), 'untouched');
  assert.equal(loadDiscoverySelection(storage, 'missing-evidence').mask, 5);
  assert.equal(loadDiscoverySelection(storage, 'changed-version'), null);
  assert.throws(() => saveDiscoverySelection({setItem() {}, getItem() {return null;}}, 'missing-evidence', 7), /readback/);
  assert.throws(() => saveDiscoverySelection({setItem() {throw new Error('denied');}}, 'missing-evidence', 7), /denied/);
  for (const corrupt of ['not json', JSON.stringify({schema: 'athenos.discovery.selection', version: 1, synthetic: true, scenario_id: 'changed-version', mask: 7}), JSON.stringify({schema: 'athenos.discovery.selection', version: 1, synthetic: true, scenario_id: 'missing-evidence', mask: 7, html: '<script>bad</script>'})]) {
    entries.set(DISCOVERY_STORAGE_PREFIX + 'missing-evidence', corrupt);
    assert.throws(() => loadDiscoverySelection(storage, 'missing-evidence'));
  }
});

// Small, controlled DOM surface for the actual module. It intentionally forbids
// HTML parsing and external effects; browser layout is verified separately.
class Element {
  constructor(tag, owner) {this.tagName = tag.toUpperCase(); this.ownerDocument = owner; this.children = []; this.attributes = new Map(); this.dataset = {}; this.listeners = new Map(); this._text = ''; this.value = ''; this.checked = false; this.hidden = false;}
  set innerHTML(_) {throw new Error('HTML parsing is forbidden');}
  set textContent(value) {this._text = String(value); this.children = [];}
  get textContent() {return this._text + this.children.map(node => node.textContent).join('');}
  append(node) {node.parentElement = this; this.children.push(node);}
  replaceChildren(...nodes) {this._text = ''; this.children = []; nodes.forEach(node => this.append(node));}
  setAttribute(key, value) {this.attributes.set(key, String(value)); if (key === 'id') this.id = value;}
  removeAttribute(key) {this.attributes.delete(key); if (key.startsWith('data-')) delete this.dataset[key.slice(5)];}
  addEventListener(type, handler) {if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(handler);}
  async dispatch(type, event) {for (const handler of this.listeners.get(type) || []) await handler(event);}
  querySelectorAll(selector) {const all = this.children.flatMap(node => [node, ...node.querySelectorAll('*')]); return selector === '*' ? all : all.filter(node => node.tagName === 'INPUT' && node.name === 'criterion');}
  closest(selector) {return selector === '[data-action]' && this.dataset.action ? this : this.parentElement?.closest(selector);}
  focus() {this.focused = true;}
  select() {this.selected = true;}
  remove() {if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(node => node !== this);}
  click() {this.clicked = true;}
}
class Document extends Element {
  constructor() {super('document', null); this.ownerDocument = this; this.body = new Element('body', this); this.append(this.body);}
  createElement(tag) {return new Element(tag, this);}
  getElementById(id) {return this.querySelectorAll('*').find(node => node.id === id) || null;}
  contains(node) {return this.querySelectorAll('*').includes(node);}
}
function fixture({page = 'scenario', mask = '0', search = '', lang = 'ru', clipboard, permissions, reducedMotion = false} = {}) {
  const doc = new Document();
  Object.assign(doc.body.dataset, {page, scenarioId: 'lost-condition', mask, lang, baseUrl: 'https://production.example/project/'});
  const form = doc.createElement('form'); form.id = 'discovery-check-form'; doc.body.append(form);
  const checks = [0, 1, 2].map(value => {const node = doc.createElement('input'); node.name = 'criterion'; node.value = String(value); form.append(node); return node;});
  const output = doc.createElement('output'); output.id = 'discovery-result'; doc.body.append(output);
  const effects = {network: 0, storage: 0, indexedDB: 0, timers: 0, navigation: []};
  const win = {
    location: {href: `${base}${page === 'result' ? 'results/lost-condition/v1/' + mask : 'scenarios/lost-condition'}/${search}`, search, assign(value) {effects.navigation.push(value);}},
    navigator: {clipboard, permissions}, addEventListener() {}, matchMedia: () => ({matches: reducedMotion}), performance: {now: () => 0},
    setInterval() {effects.timers++; return 1;}, clearInterval() {}, setTimeout() {},
    fetch() {effects.network++; throw new Error('No network');},
  };
  Object.defineProperty(win, 'localStorage', {get() {effects.storage++; throw new Error('No storage on load');}});
  Object.defineProperty(win, 'indexedDB', {get() {effects.indexedDB++; throw new Error('No workspace access');}});
  const runtime = initDiscovery(doc, win);
  const click = async action => {
    const button = doc.createElement('button'); button.dataset.action = action; button.type = 'button'; doc.body.append(button);
    await doc.dispatch('click', {target: button, preventDefault() {}});
  };
  return {doc, win, form, output, checks, effects, runtime, click};
}

test('opening a published result does not restore storage, start timers, contact services, or touch the workspace', () => {
  const {runtime, effects, output} = fixture({page: 'result', mask: '3', search: '?state=7&text=%3Cscript%3E'});
  assert.equal(runtime.getMask(), 3);
  assert.equal(output.dataset.status, 'needs_work');
  assert.deepEqual(effects, {network: 0, storage: 0, indexedDB: 0, timers: 0, navigation: []});
});

test('a published snapshot stays immutable until an explicit remix opens its separate exercise', async () => {
  const {runtime, checks, form, output, effects, doc, click} = fixture({page: 'result', mask: '2', search: '?state=7'});
  assert.ok(checks.every(node => node.disabled));
  assert.throws(() => runtime.setMask(7), /immutable/);
  checks.forEach(node => {node.checked = true;});
  assert.equal(runtime.getMask(), 2, 'the URL state remains authoritative even if a DOM property is changed');
  await form.dispatch('change', {target: checks[0]});
  assert.deepEqual(checks.map(node => node.checked), [false, true, false]);
  await click('restore-local');
  assert.equal(effects.storage, 0);
  assert.equal(output.dataset.status, 'needs_work');
  assert.match(doc.getElementById('discovery-status').textContent, /неизменяемый/);
  await click('remix');
  assert.deepEqual(effects.navigation, [`${base}scenarios/lost-condition/?state=2`]);
});

test('rendering uses literal text nodes even if content contains HTML-like markup', () => {
  const doc = new Document(), output = doc.createElement('output'); doc.body.append(output);
  const original = SCENARIOS[0].ru.reasons[0];
  try {
    SCENARIOS[0].ru.reasons[0] = '<img src=x onerror="steal()">';
    renderDiscoveryResult(doc, output, 'lost-condition', 0, 'ru');
    assert.ok(output.textContent.includes('<img src=x onerror="steal()">'));
    assert.equal(output.querySelectorAll('*').some(node => node.tagName === 'IMG' || node.tagName === 'SCRIPT'), false);
  } finally {SCENARIOS[0].ru.reasons[0] = original;}
});

test('clipboard failure shows selectable fallback and never claims the link was copied', async () => {
  const {doc, click} = fixture({search: '?state=6', clipboard: {writeText: async () => {throw new Error('denied');}}});
  await click('share');
  const field = doc.getElementById('discovery-copy-text');
  assert.equal(field.value, `${base}results/lost-condition/v1/6/`);
  assert.equal(field.selected, true);
  assert.match(doc.getElementById('discovery-status').textContent, /вручную/);
  assert.doesNotMatch(doc.getElementById('discovery-status').textContent, /Ссылка скопирована/);
});

test('clipboard success is announced only after the write and matching readback finish', async () => {
  let release, copied, releaseRead;
  const gate = new Promise(resolve => {release = resolve;});
  const readGate = new Promise(resolve => {releaseRead = resolve;});
  const {doc, click} = fixture({lang: 'en', search: '?state=7', permissions: {query: async () => ({state: 'granted'})}, clipboard: {writeText(text) {copied = text; return gate;}, readText: () => readGate}});
  const pending = click('share');
  assert.doesNotMatch(doc.getElementById('discovery-status').textContent, /Link copied/);
  release(); await Promise.resolve();
  assert.doesNotMatch(doc.getElementById('discovery-status').textContent, /Link copied/, 'a successful write is not enough');
  releaseRead(copied); await pending;
  assert.equal(copied, `${base}en/results/lost-condition/v1/7/`);
  assert.match(doc.getElementById('discovery-status').textContent, /Link copied/);
  assert.match(doc.getElementById('discovery-status').textContent, /No message was sent/);
});

test('an empty or mismatched clipboard readback offers the exact link without claiming it was copied', async () => {
  for (const readback of ['', 'a different clipboard value']) {
    let written;
    const {doc, click} = fixture({search: '?state=6', permissions: {query: async () => ({state: 'granted'})}, clipboard: {writeText: async text => {written = text;}, readText: async () => readback}});
    await click('share');
    const field = doc.getElementById('discovery-copy-text');
    assert.equal(written, `${base}results/lost-condition/v1/6/`);
    assert.equal(field.value, written);
    assert.equal(field.selected, true);
    assert.equal(doc.getElementById('discovery-status').textContent, 'Ссылка подготовлена. Скопируйте её вручную.');
  }
});

test('clipboard verification never requests a new read permission and safely handles denied reads', async () => {
  for (const state of ['prompt', 'denied', 'unsupported']) {
    let reads = 0;
    const permissions = state === 'unsupported' ? undefined : {query: async () => ({state})};
    const {doc, click} = fixture({permissions, clipboard: {writeText: async () => {}, readText: async () => {reads++; return '';}}});
    await click('share');
    assert.equal(reads, 0, `readText must not be called for ${state}`);
    assert.equal(doc.getElementById('discovery-status').textContent, 'Ссылка подготовлена. Скопируйте её вручную.');
  }
  const {doc, click} = fixture({permissions: {query: async () => ({state: 'granted'})}, clipboard: {writeText: async () => {}, readText: async () => {throw new Error('NotAllowedError');}}});
  await click('share');
  assert.equal(doc.getElementById('discovery-status').textContent, 'Ссылка подготовлена. Скопируйте её вручную.');
});

test('checking a scenario describes its variant link without claiming deployment from a preview', async () => {
  for (const lang of ['ru', 'en']) {
    const {doc, click} = fixture({lang});
    await click('check');
    const status = doc.getElementById('discovery-status').textContent;
    assert.doesNotMatch(status, /опубликован|already published/i);
    assert.match(status, lang === 'ru' ? /соответствующую страницу учебного варианта/ : /corresponding synthetic variant page/);
  }
});

test('replay is manual, respects reduced motion, and reports the chosen outcome', () => {
  const {runtime, effects, doc} = fixture({search: '?state=2', reducedMotion: true});
  assert.equal(effects.timers, 0);
  runtime.play();
  assert.equal(effects.timers, 0);
  assert.match(doc.getElementById('discovery-replay').textContent, /режим без движения/);
  for (const mask of [0, 3, 7]) {
    const frames = discoveryReplayFrames('lost-condition', mask, 'en');
    assert.deepEqual(frames.map(frame => frame.at), [0, 3, 6, 9]);
    assert.ok(frames[3].text.includes(mask === 7 ? 'Synthetic check passed' : 'Needs work'));
  }
});

test('the distribution module has no network, workspace database, or automatic publishing capability', async () => {
  const source = await readFile(new URL('../dist/discovery.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|indexedDB)\s*[.(]/);
  assert.doesNotMatch(source, /(?:innerHTML|outerHTML)\s*=/);
  assert.doesNotMatch(source, /from\s+['"][^'"]*(?:workspace-store|app\.mjs|telemetry)/);
  const embed = discoveryEmbedCode('lost-condition', 'en', base);
  assert.ok(embed.includes(`${base}en/embed/lost-condition/`));
  assert.ok(embed.includes('sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"'), 'module scripts retain their real origin inside trusted embeds');
  assert.ok(!embed.includes('allow-top-navigation'));
});
