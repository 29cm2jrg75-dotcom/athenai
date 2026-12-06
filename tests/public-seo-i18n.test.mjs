import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES, getLocale, setLocale, requestedLocaleFromUrl, normalizeAppliedLocaleUrl, publicDocumentHref, updatePublicDocumentLinks, initLocalization } from '../dist/i18n.mjs';

test('language entry accepts exactly one supported language and rejects duplicate or arbitrary values', () => {
  for (const { id } of LANGUAGES) assert.equal(requestedLocaleFromUrl('https://halab.example.org/lab/?lang=' + id), id);
  for (const query of ['', '?lang=', '?lang=EN', '?lang=en-US', '?lang=__proto__', '?lang=https://attacker.example', '?lang=en&lang=ru', '?lang=en&lang=en', '?lang=%20en', '?lang=ar%00', '?language=en']) {
    assert.equal(requestedLocaleFromUrl('https://halab.example.org/' + query), null, query);
  }
  assert.equal(requestedLocaleFromUrl('not a URL'), null);
});

test('URL normalization removes only the successfully applied language and preserves the same path, query and fragment', () => {
  const input = 'https://halab.example.org/lab/?experiment=fictional&lang=ar#tasks';
  assert.equal(normalizeAppliedLocaleUrl(input, 'ar'), 'https://halab.example.org/lab/?experiment=fictional#tasks');
  assert.equal(normalizeAppliedLocaleUrl(input, 'ru'), null);
  assert.equal(normalizeAppliedLocaleUrl('https://halab.example.org/?lang=en&lang=ru', 'ru'), null);
  assert.equal(normalizeAppliedLocaleUrl(input, '__proto__'), null);
});

function link(kind, href, offline = false) {
  const attributes = new Map([['href', href]]);
  return { dataset: { publicDoc: kind, ...(offline ? { offlineDocument: kind } : {}) }, getAttribute: name => attributes.get(name), setAttribute: (name, value) => attributes.set(name, value) };
}

test('language switching updates only declared documentation links and uses actual Chinese hreflang', () => {
  const about = link('about', './about/'), guide = link('guide', './guide/'), unknown = link('secrets', './untouched/');
  const root = { querySelectorAll: selector => { assert.equal(selector, 'a[data-public-doc]'); return [about, guide, unknown]; } };
  updatePublicDocumentLinks(root, 'zh');
  assert.equal(about.getAttribute('href'), './zh/about/'); assert.equal(guide.getAttribute('href'), './zh/guide/');
  assert.equal(about.getAttribute('hreflang'), 'zh-Hans'); assert.equal(unknown.getAttribute('href'), './untouched/');
  updatePublicDocumentLinks(root, 'ru'); assert.equal(about.getAttribute('href'), './about/');
  assert.equal(publicDocumentHref('../guide', 'en'), null); assert.equal(publicDocumentHref('guide', '__proto__'), './guide/');
});

test('offline language switching preserves the generated Blob and targets its namespaced local section', () => {
  const ready = link('guide', 'blob:https://halab.example.org/synthetic-id#ru-guide', true);
  const pending = link('about', './about/', true);
  updatePublicDocumentLinks({ querySelectorAll: () => [ready, pending] }, 'ar');
  assert.equal(ready.getAttribute('href'), 'blob:https://halab.example.org/synthetic-id#ar-guide');
  assert.equal(pending.getAttribute('href'), './about/');
});

function environment(t, { url, stored = 'ru', failStorage = false, failHistory = false } = {}) {
  const keys = ['document', 'window', 'localStorage', 'MutationObserver'];
  const prior = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const calls = [], anchors = [link('about', './about/'), link('guide', './guide/')];
  const values = new Map([['athenos.ui.locale', stored]]);
  const document = { documentElement: { lang: 'ru', dir: 'ltr' }, body: {}, nodeType: 9,
    getElementById: () => null, querySelectorAll: selector => selector === 'a[data-public-doc]' ? anchors : [] };
  const history = { state: { sample: 'retained' }, replaceState(state, title, nextUrl) {
    calls.push({ language: document.documentElement.lang, direction: document.documentElement.dir, href: anchors[0].getAttribute('href'), nextUrl, state });
    if (failHistory) throw new Error('history unavailable');
  } };
  Object.assign(globalThis, { document, window: { location: { href: url }, history },
    localStorage: { getItem(key) { if (failStorage) throw new Error('storage unavailable'); return values.get(key) ?? null; }, setItem(key, value) { if (failStorage) throw new Error('storage unavailable'); values.set(key, value); } },
    MutationObserver: class { observe() {} disconnect() {} },
  });
  t.after(() => { for (const key of keys) { const descriptor = prior.get(key); if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } setLocale('ru', { persist: false }); });
  setLocale('ru', { persist: false });
  return { document, calls, values, anchors };
}

test('initialization applies the requested RTL locale and its links before changing history', t => {
  const state = environment(t, { url: 'https://halab.example.org/lab/?lang=ar#registry', stored: 'en' });
  const cleanup = initLocalization();
  assert.equal(getLocale(), 'ar'); assert.equal(state.values.get('athenos.ui.locale'), 'ar');
  assert.deepEqual(state.calls, [{ language: 'ar', direction: 'rtl', href: './ar/about/', nextUrl: 'https://halab.example.org/lab/#registry', state: { sample: 'retained' } }]);
  cleanup();
});

test('invalid language entry preserves the saved preference and does not normalize or navigate', t => {
  const state = environment(t, { url: 'https://halab.example.org/?lang=en&lang=ar', stored: 'fr' });
  const cleanup = initLocalization();
  assert.equal(getLocale(), 'fr'); assert.equal(state.anchors[1].getAttribute('href'), './fr/guide/');
  assert.deepEqual(state.calls, []); assert.equal(state.values.get('athenos.ui.locale'), 'fr');
  cleanup();
});

test('blocked storage or history does not prevent an explicit language from working for this session', t => {
  const state = environment(t, { url: 'https://halab.example.org/?lang=ja', failStorage: true, failHistory: true });
  const cleanup = initLocalization();
  assert.equal(getLocale(), 'ja'); assert.equal(state.document.documentElement.lang, 'ja');
  assert.equal(state.anchors[0].getAttribute('href'), './ja/about/');
  assert.equal(state.calls.length, 1); cleanup();
});
