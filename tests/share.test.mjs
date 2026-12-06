import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  HELPFUL_STORAGE_KEY, SHARE_COPY as S, SOCIAL_SERVICES, validatePublicShareUrl, validateGitHubRepoUrl,
  createSharePayload, createSocialIntents, readHelpfulPreference, writeHelpfulPreference,
  copyShareText, requestNativeShare,
} from '../dist/share.mjs';
import { createSharing } from '../dist/share-ui.mjs';
import { translateText as t, formatUiText, LANGUAGES, setLocale } from '../dist/i18n.mjs';
import { configureSharingHtml, runConfigureSharing } from '../scripts/configure-sharing.mjs';

const PUBLIC = 'https://athenos.example.org/lab/';
const GITHUB = 'https://github.com/example-owner/example-project';
const HTML = '<!doctype html><html><head><meta charset="utf-8"><meta name="athenos-public-url" content=""><meta name="athenos-github-url" content=""><meta http-equiv="Content-Security-Policy" content="connect-src \'none\'"><title>AthenOS</title></head><body><main>UNCHANGED BODY</main></body></html>';
const memoryStorage = () => {
  const rows = new Map(), writes = [];
  return { rows, writes, getItem: key => rows.get(key) ?? null,
    setItem(key, value) { writes.push([key, value]); rows.set(key, value); } };
};
const flush = () => new Promise(resolve => setImmediate(resolve));

test('public sharing accepts explicit HTTPS domains and canonicalizes their spelling', () => {
  assert.deepEqual(validatePublicShareUrl(PUBLIC), { ok: true, url: PUBLIC, reason: null });
  assert.equal(validatePublicShareUrl('https://ATHENOS.example.org:443/lab/').url, PUBLIC);
  assert.equal(validatePublicShareUrl('https://athenos.example.org/документация/').ok, true);
  assert.equal(validatePublicShareUrl('https://athenos.dev/').ok, true);
  assert.equal(validatePublicShareUrl('https://athenos.pages.dev/').ok, true);
});

test('blank, credentials, query, fragments, ambiguous paths and private addresses cannot become share targets', () => {
  const bad = ['', ' ', null, undefined, '/relative', 'http://example.org/', 'javascript:alert(1)',
    'https://user:secret@example.org/', 'https://@example.org/', 'https://example.org/?token=PRIVATE',
    'https://example.org/?', 'https://example.org/#', 'https://example.org/#PRIVATE', 'https://example.org:9443/',
    'https://localhost/', 'https://localhost.localdomain/', 'https://lab.internal/', 'https://example.test/',
    'https://lab.local/', 'https://single/', 'https://example.org./', 'https://10.0.0.1/', 'https://172.16.0.1/',
    'https://192.168.1.1/', 'https://169.254.169.254/', 'https://127.0.0.1/', 'https://2130706433/',
    'https://0177.0.0.1/', 'https://0x7f000001/', 'https://[::1]/', 'https://[fc00::1]/',
    'https://[::ffff:127.0.0.1]/', 'https://8.8.8.8/', 'https://preview.example.org/',
    'https://site-preview.example.org/', 'https://site-git-branch.example.org/', 'https://demo.trycloudflare.com/',
    'https://git.' + 'chatgpt-team.site/site/', 'https://example.org/preview/secret/', 'https://example.org/pr%65view/secret/',
    'https://example.org/%2570review/secret/', 'https://example.org/owner/secret/',
    'https://example.org/preview/../public/', 'https://example.org/a%2fb/', 'https://example.org/a%0Ab/',
    'https://example.org/\\private', 'https://example.org/\nprivate', 'https://example.org/%not-valid'];
  for (const value of bad) assert.equal(validatePublicShareUrl(value).ok, false, String(value));
});

test('GitHub requires a repository URL and never implies OpenAI affiliation by default', () => {
  assert.equal(validateGitHubRepoUrl(GITHUB).url, GITHUB);
  assert.equal(validateGitHubRepoUrl(GITHUB + '/').url, GITHUB);
  for (const value of ['', 'https://github.com/example-owner', 'https://github.com/example-owner/example-project/tree/main',
    GITHUB + '.git', GITHUB + '?tab=readme', GITHUB + '#readme', 'https://github.com.evil.example.org/owner/repo',
    'https://github.com@evil.example.org/owner/repo', 'https://github.com/owner/part/../repo',
    'https://github.com/openai/example-project', 'https://github.com/OpenAI/example-project']) {
    assert.equal(validateGitHubRepoUrl(value).ok, false, value);
  }
  assert.equal(validateGitHubRepoUrl('https://github.com/openai/example-project', { allowOpenAI: true }).ok, true);
});

test('payload projection excludes private context and does not invent a URL when config is blank', () => {
  const fields = { title: 'AthenOS', description: 'Public description.', tasks: ['PRIVATE_TASK'],
    email: 'PRIVATE_EMAIL', metrics: { tokens: 123 }, currentUrl: 'https://preview.example.org/?token=PRIVATE' };
  const value = createSharePayload(PUBLIC, fields);
  assert.deepEqual(value, { ok: true, title: 'AthenOS', text: 'Public description.', url: PUBLIC,
    can_share: true, url_state: null, copyText: 'Public description.\n' + PUBLIC });
  assert.equal(JSON.stringify(value).includes('PRIVATE'), false);
  const blank = createSharePayload('', fields);
  assert.equal(blank.can_share, false);
  assert.equal(blank.url, '');
  assert.equal(blank.copyText, fields.description);
  assert.deepEqual(createSocialIntents(blank), []);
});

test('social intents encode only public URL and fixed text, including punctuation and non-Latin characters', () => {
  const description = 'A&B #1 ? привет / 科学';
  const links = createSocialIntents(createSharePayload(PUBLIC, { title: 'AthenOS', description }));
  assert.deepEqual(links.map(row => row.id), ['x', 'telegram', 'whatsapp', 'threads', 'bluesky']);
  const endpoints = { x: 'https://x.com/intent/tweet', telegram: 'https://t.me/share/url', whatsapp: 'https://wa.me/', threads: 'https://www.threads.com/intent/post', bluesky: 'https://bsky.app/intent/compose' };
  for (const row of links) {
    const url = new URL(row.url);
    assert.equal(url.origin + url.pathname, endpoints[row.id]);
    if (row.id === 'whatsapp') {
      assert.deepEqual([...url.searchParams.keys()], ['text']);
      assert.equal(url.searchParams.get('text'), description + '\n' + PUBLIC);
    } else if (row.id === 'bluesky') {
      assert.deepEqual([...url.searchParams.keys()], ['text']);
      assert.equal(url.searchParams.get('text'), 'AthenOS\n' + PUBLIC);
    } else {
      assert.deepEqual([...url.searchParams.keys()], ['url', 'text']);
      assert.equal(url.searchParams.get('url'), PUBLIC);
      assert.equal(url.searchParams.get('text'), description);
    }
    assert.equal(url.hash, '');
  }
  assert.deepEqual(createSocialIntents({ url: 'https://example.org/?token=SECRET', text: 'Public' }), []);
  assert.deepEqual(createSocialIntents({ url: PUBLIC, title: 'Title\nPRIVATE', text: 'Public' }), []);
});

test('thirteen service choices are explicit and immutable, with ordinary home pages instead of invented AthenOS profiles', () => {
  assert.deepEqual(SOCIAL_SERVICES.map(service => service.id), ['vk', 'youtube', 'instagram', 'x', 'linkedin', 'telegram', 'whatsapp', 'facebook', 'reddit', 'threads', 'bluesky', 'pinterest', 'tiktok']);
  assert.equal(Object.isFrozen(SOCIAL_SERVICES), true);
  for (const service of SOCIAL_SERVICES) {
    assert.equal(Object.isFrozen(service), true);
    const url = new URL(service.home);
    assert.equal(url.protocol, 'https:'); assert.equal(url.pathname, '/');
    assert.equal(url.search, ''); assert.equal(url.hash, ''); assert.equal(url.username, '');
  }
});

test('Bluesky never truncates the public URL or generates an oversized draft', () => {
  const address = 'https://athenos.example.org/' + 'a'.repeat(310);
  const links = createSocialIntents(createSharePayload(address));
  assert.equal(links.some(link => link.id === 'bluesky'), false);
  for (const link of links) assert.ok(decodeURIComponent(link.url).includes(address));
  for (const { id } of LANGUAGES) {
    const payload = createSharePayload(PUBLIC, { title: t(S.shareTitle, id), description: t(S.description, id) });
    const link = createSocialIntents(payload).find(link => link.id === 'bluesky');
    assert.ok(link, id); assert.ok(Array.from(new URL(link.url).searchParams.get('text')).length <= 300, id);
  }
});

test('helpfulness persists exactly one boolean value and verifies storage by reading back', () => {
  const storage = memoryStorage();
  assert.deepEqual(readHelpfulPreference(storage), { ok: true, value: false, present: false });
  assert.equal(writeHelpfulPreference(storage, true).saved, true);
  assert.equal(readHelpfulPreference(storage).value, true);
  assert.equal(writeHelpfulPreference(storage, false).saved, true);
  assert.deepEqual(storage.writes, [[HELPFUL_STORAGE_KEY, 'true'], [HELPFUL_STORAGE_KEY, 'false']]);
  assert.equal(storage.rows.size, 1);
  assert.equal(writeHelpfulPreference(storage, 123).ok, false);
  const ignored = { setItem() {}, getItem() { return null; } };
  assert.equal(writeHelpfulPreference(ignored, true).saved, false);
  storage.rows.set(HELPFUL_STORAGE_KEY, '{"count":1000}');
  assert.equal(readHelpfulPreference(storage).ok, false);
});

test('clipboard success is reported only after fulfillment and rejection is not called copied', async () => {
  let release, copied = '';
  const clipboard = { writeText(value) { copied = value; return new Promise(resolve => { release = resolve; }); } };
  let settled = false;
  const promise = copyShareText(clipboard, 'Exact public text').then(result => { settled = true; return result; });
  await Promise.resolve();
  assert.equal(copied, 'Exact public text'); assert.equal(settled, false);
  release(); assert.deepEqual(await promise, { ok: true, copied: true });
  assert.equal((await copyShareText({ writeText() { throw new Error('Denied'); } }, 'Public')).copied, false);
  assert.equal((await copyShareText(undefined, 'Public')).copied, false);
});

test('native sharing projects three safe fields and never claims delivery or publication', async () => {
  let received;
  const payload = { ...createSharePayload(PUBLIC), tasks: ['PRIVATE'], files: ['PRIVATE'] };
  const result = await requestNativeShare({ canShare: () => true, async share(value) { received = value; } }, payload);
  assert.deepEqual(Object.keys(received), ['title', 'text', 'url']);
  assert.equal(JSON.stringify(received).includes('PRIVATE'), false);
  assert.equal(result.ok, true); assert.equal(result.delivered, false); assert.equal(result.published, false);
  const canceled = await requestNativeShare({ async share() { const error = new Error(); error.name = 'AbortError'; throw error; } }, payload);
  assert.equal(canceled.reason, 'native_canceled');
  let calls = 0;
  await requestNativeShare({ share() { calls++; } }, { ...payload, url: '' });
  assert.equal(calls, 0);
});

test('metadata plan replaces only explicit sharing fields and computes image under the chosen site path', () => {
  const result = configureSharingHtml(HTML, { publicUrl: PUBLIC, githubUrl: GITHUB });
  assert.equal(result.ok, true);
  assert.equal(result.public_url, PUBLIC);
  assert.equal(result.github_url, GITHUB);
  assert.equal(result.image_url, PUBLIC + 'athenos-mark.png');
  assert.ok(result.html.includes(`<meta property="og:url" content="${PUBLIC}">`));
  assert.ok(result.html.includes(`<meta name="twitter:image" content="${PUBLIC}athenos-mark.png">`));
  assert.ok(result.html.includes("connect-src 'none'"));
  assert.ok(result.html.includes('<body><main>UNCHANGED BODY</main></body>'));
  assert.equal(configureSharingHtml(result.html, { publicUrl: PUBLIC, githubUrl: GITHUB }).html, result.html);
  assert.equal(configureSharingHtml(HTML, { publicUrl: PUBLIC + 'index.html' }).image_url, PUBLIC + 'athenos-mark.png');
  assert.equal(configureSharingHtml(HTML, { publicUrl: PUBLIC.slice(0, -1) }).image_url, PUBLIC + 'athenos-mark.png');
});

test('actual current index can be configured on a copy with both URLs and absolute Open Graph metadata', async () => {
  const original = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const result = configureSharingHtml(original, { publicUrl: PUBLIC, githubUrl: GITHUB });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal((result.html.match(/name="athenos-public-url"/g) || []).length, 1);
  assert.equal((result.html.match(/name="athenos-github-url"/g) || []).length, 1);
  assert.equal((result.html.match(/rel="canonical"/g) || []).length, 1);
  assert.ok(result.html.includes(`<meta property="og:image" content="${PUBLIC}athenos-mark.png">`));
  assert.ok(result.html.includes(`<meta name="twitter:image" content="${PUBLIC}athenos-mark.png">`));
  assert.ok(result.html.includes(`<meta name="athenos-github-url" content="${GITHUB}">`));
  assert.equal(result.html.slice(result.html.indexOf('<body>')), original.slice(original.indexOf('<body>')));
  assert.equal(await readFile(new URL('../dist/index.html', import.meta.url), 'utf8'), original);
});

test('metadata rejects duplicate attributes and removes quoted-angle targets without leaving stale fragments', () => {
  for (const tag of [
    '<meta property="og:url" property="irrelevant" content="https://editor.example.test/preview/PRIVATE">',
    '<link rel="canonical" rel="stylesheet" href="https://editor.example.test/preview/PRIVATE">',
    '<meta PROPERTY="og:url" property="irrelevant" content="PRIVATE">',
  ]) {
    const result = configureSharingHtml(`<html><head>${tag}</head><body></body></html>`, { publicUrl: PUBLIC });
    assert.equal(result.ok, false); assert.equal(result.error, 'html_attributes');
  }
  const quoted = configureSharingHtml('<html><head><meta property="og:url" content="https://example.test/a>b"></head><body></body></html>', { publicUrl: PUBLIC });
  assert.equal(quoted.ok, true);
  assert.equal(quoted.html.includes('example.test'), false);
  assert.equal(quoted.html.includes('b">'), false);
  const malformed = configureSharingHtml('<html><head><meta name="athenos-public-url" content="unclosed></head><body></body></html>', { publicUrl: PUBLIC });
  assert.equal(malformed.ok, false);
});

test('metadata tokenizer preserves comments, script text and quoted non-target content', () => {
  const preserved = '<!-- <meta name="athenos-public-url" content="COMMENT"> --><script>const text = \'<meta name="athenos-public-url" content="SCRIPT">\';</script><meta name="description" content="A > B">';
  const input = `<html><head>${preserved}</head><body></body></html>`;
  const result = configureSharingHtml(input, { publicUrl: PUBLIC });
  assert.equal(result.ok, true);
  assert.ok(result.html.includes(preserved));
});

test('metadata fails closed on abrupt comments and unsupported head parsing modes', () => {
  const privateTag = '<meta property="og:url" content="https://editor.example.test/preview/PRIVATE">';
  for (const prefix of ['<!-- x --!>', '<!-->', '<!--->', '<!-- nested <!-->', '<!bogus "', '<?bogus "']) {
    const result = configureSharingHtml(`<html><head>${prefix}${privateTag}<!-- end --></head><body></body></html>`, { publicUrl: PUBLIC });
    assert.equal(result.ok, false, prefix);
    assert.equal(Object.hasOwn(result, 'html'), false);
  }
  for (const content of ['<noscript>' + privateTag + '</noscript>', '<script><!-- <script></script>' + privateTag + '</script>',
    '<script></script attribute>' + privateTag]) {
    assert.equal(configureSharingHtml(`<html><head>${content}</head><body></body></html>`, { publicUrl: PUBLIC }).ok, false);
  }
});

test('CLI dry-run is read-only; confirmed writes affect only a temporary explicitly selected HTML file', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'athenos-share-test-')), file = join(folder, 'index.html');
  try {
    await writeFile(file, HTML);
    const output = [];
    const args = ['--public-url', PUBLIC, '--github-url', GITHUB, '--file', file];
    assert.equal(await runConfigureSharing([...args, '--dry-run'], value => output.push(JSON.parse(value))), 0);
    assert.equal(output.at(-1).written, false);
    assert.equal(output.at(-1).network_performed, false);
    assert.equal(await readFile(file, 'utf8'), HTML);
    assert.equal(await runConfigureSharing(args, value => output.push(JSON.parse(value))), 0);
    assert.equal(output.at(-1).readback_confirmed, true);
    assert.equal(output.at(-1).published, false);
    assert.equal(await readFile(file, 'utf8'), configureSharingHtml(HTML, { publicUrl: PUBLIC, githubUrl: GITHUB }).html);
    const saved = await readFile(file, 'utf8');
    assert.equal(await runConfigureSharing(['--public-url', 'https://user:PRIVATE@example.org/?token=PRIVATE', '--file', file], value => output.push(JSON.parse(value))), 1);
    assert.equal(await readFile(file, 'utf8'), saved);
    assert.equal(JSON.stringify(output.at(-1)).includes('PRIVATE'), false);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

function browserHarness({ publicUrl = '', githubUrl = '', navigator = {} } = {}) {
  const descriptors = new Map(), notifications = [], store = memoryStorage(), field = { value: '', selected: false,
    focus() {}, select() { this.selected = true; }, setSelectionRange(start, end) { this.range = [start, end]; } };
  const listeners = new Map();
  const dialog = { open: false, innerHTML: '', className: '', isConnected: true,
    setAttribute() {}, addEventListener(type, handler) { listeners.set(type, handler); },
    querySelector(selector) { return selector === '#sharing-manual-text' ? field : null; },
    showModal() { this.open = true; }, close() { this.open = false; listeners.get('close')?.(); }, remove() {} };
  const meta = { 'athenos-public-url': publicUrl, 'athenos-github-url': githubUrl };
  const document = { title: 'PRIVATE TASK TITLE', activeElement: null,
    body: { appendChild() {} }, createElement: () => dialog, querySelector: () => null,
    querySelectorAll(selector) {
      const name = selector.match(/^meta\[name="([^"]+)"\]$/)?.[1];
      return name ? [{ getAttribute: () => meta[name] ?? '' }] : [];
    } };
  for (const [name, value] of Object.entries({ document, navigator, localStorage: store,
    location: { href: 'https://preview.example.org/owner/PRIVATE?token=PRIVATE#PRIVATE' },
    fetch: () => { throw new Error('No requests allowed'); },
    open: () => { throw new Error('No automatic service opening allowed'); } })) {
    descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  }
  const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const sharing = createSharing({ esc, icon: name => `<svg data-icon="${name}"></svg>`, notify: (message, error) => notifications.push({ message, error }) });
  return { sharing, dialog, field, notifications, store, restore() { sharing.destroy();
    for (const [name, descriptor] of descriptors) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; } } };
}

test('UI with blank configuration exposes no social href and never uses private browser location or title', () => {
  const browser = browserHarness();
  try {
    const html = browser.sharing.renderPanel();
    assert.equal(html.includes('PRIVATE'), false);
    assert.equal(/href=/.test(html), false);
    assert.match(html, /data-action="share-copy-link" disabled/);
    assert.doesNotMatch(html, /data-action="share-copy-description" disabled/);
    assert.equal(browser.sharing.handleAction('unrelated'), false);
    browser.sharing.markUseful();
    assert.ok(browser.sharing.renderPanel().includes(t(S.afterUse)));
  } finally { browser.restore(); }
});

test('configured social and GitHub anchors carry safe target and referrer attributes', () => {
  const browser = browserHarness({ publicUrl: PUBLIC, githubUrl: GITHUB });
  try {
    const anchors = browser.sharing.renderPanel().match(/<a\b[^>]+>/g);
    assert.equal(anchors.length, 15);
    for (const anchor of anchors) {
      assert.ok(anchor.includes('target="_blank"'));
      assert.ok(anchor.includes('rel="noopener noreferrer"'));
      assert.ok(anchor.includes('referrerpolicy="no-referrer"'));
      assert.equal(anchor.includes('PRIVATE'), false);
    }
  } finally { browser.restore(); }
});

test('all thirteen visible services distinguish five composers from eight copy actions in all twelve UI languages', () => {
  for (const language of LANGUAGES) {
    setLocale(language.id, { persist: false });
    const browser = browserHarness({ publicUrl: PUBLIC });
    try {
      const html = browser.sharing.renderPanel();
      const tags = [...html.matchAll(/<(?:a|button)\b[^>]*data-share-service="([^"]+)"[^>]*>/g)];
      assert.deepEqual(tags.map(match => match[1]), SOCIAL_SERVICES.map(service => service.id), language.id);
      assert.equal((html.match(/data-share-mode="intent"/g) || []).length, 5);
      assert.equal((html.match(/data-share-mode="copy"/g) || []).length, 8);
      assert.equal((html.match(/data-share-home=/g) || []).length, 8);
      for (const service of SOCIAL_SERVICES) {
        const tag = tags.find(match => match[1] === service.id)[0];
        const copy = tag.includes('data-share-mode="copy"');
        assert.ok(tag.includes(formatUiText(copy ? S.serviceCopyFor : S.serviceIntentFor, [service.name])), language.id + '/' + service.id);
        assert.ok(tag.includes(t(copy ? S.serviceCopyHint : S.serviceIntentHint)), language.id + '/' + service.id);
      }
      assert.doesNotMatch(html, /\{n\d+\}/);
      if (language.id !== 'ru') assert.doesNotMatch(html, /[А-Яа-яЁё]/u, language.id);
    } finally { browser.restore(); setLocale('ru', { persist: false }); }
  }
});

test('a service copy waits for clipboard completion, copies only the canonical URL and never opens or posts automatically', async () => {
  let release, copied, writes = 0;
  const browser = browserHarness({ publicUrl: PUBLIC, navigator: { clipboard: { writeText(value) { writes += 1; copied = value; return new Promise(resolve => { release = resolve; }); } } } });
  try {
    browser.sharing.renderPanel(); assert.equal(writes, 0);
    assert.equal(browser.sharing.handleAction('share-copy-service', 'youtube'), true);
    assert.equal(copied, PUBLIC); assert.equal(writes, 1); assert.equal(browser.notifications.length, 0);
    browser.sharing.handleAction('share-copy-service', 'instagram'); assert.equal(writes, 1, 'a pending copy cannot duplicate the write');
    release(); await flush();
    assert.deepEqual(browser.notifications.at(-1), { message: t(S.serviceCopied), error: false });
    assert.ok(browser.notifications.at(-1).message.includes('не подтверждена'));
  } finally { browser.restore(); }
});

test('unknown services cannot trigger copy and a missing public URL is not replaced with the browser URL', async () => {
  const writes = [], browser = browserHarness({ navigator: { clipboard: { async writeText(value) { writes.push(value); } } } });
  try {
    for (const id of ['__proto__', 'https://attacker.example', 'youtube"', '', undefined]) assert.equal(browser.sharing.handleAction('share-copy-service', id), false);
    assert.equal(browser.sharing.handleAction('share-copy-service', 'vk'), true); await flush();
    assert.deepEqual(writes, []); assert.ok(browser.notifications.at(-1).message.includes(t(S.publicPending)));
  } finally { browser.restore(); }
});

test('service copy refusal offers exactly the public URL in the manual field without claiming success', async () => {
  const browser = browserHarness({ publicUrl: PUBLIC, navigator: { clipboard: { async writeText() { throw new Error('Denied'); } } } });
  try {
    browser.sharing.handleAction('share-copy-service', 'tiktok'); await flush();
    assert.equal(browser.dialog.open, true); assert.equal(browser.field.selected, true);
    assert.ok(browser.dialog.innerHTML.includes(PUBLIC)); assert.equal(browser.dialog.innerHTML.includes('PRIVATE'), false);
    assert.equal(browser.notifications.some(row => row.message === t(S.serviceCopied)), false);
  } finally { browser.restore(); }
});

test('UI waits for clipboard resolution and copies exactly the public generic description', async () => {
  let release, captured;
  const browser = browserHarness({ navigator: { clipboard: { writeText(value) { captured = value; return new Promise(resolve => { release = resolve; }); } } } });
  try {
    assert.equal(browser.sharing.handleAction('share-copy-description'), true);
    assert.equal(browser.notifications.length, 0);
    assert.equal(captured, t(S.description));
    assert.equal(captured.includes('PRIVATE'), false);
    release(); await flush();
    assert.deepEqual(browser.notifications.at(-1), { message: t(S.copiedDescription), error: false });
  } finally { browser.restore(); }
});

test('UI clipboard fallback selects a readonly manual field without claiming it was copied', async () => {
  const browser = browserHarness({ navigator: { clipboard: { async writeText() { throw new Error('Denied'); } } } });
  try {
    browser.sharing.handleAction('share-copy-description'); await flush();
    assert.equal(browser.dialog.open, true);
    assert.equal(browser.field.selected, true);
    assert.match(browser.dialog.innerHTML, /<textarea[^>]+readonly/);
    assert.ok(browser.dialog.innerHTML.includes(t(S.description)));
    assert.equal(browser.notifications.some(row => row.message === t(S.copiedDescription)), false);
  } finally { browser.restore(); }
});

test('UI helpful state is read back from the boolean preference for rendering and toggling', () => {
  const browser = browserHarness();
  try {
    browser.sharing.handleAction('share-helpful');
    assert.equal(browser.store.rows.get(HELPFUL_STORAGE_KEY), 'true');
    assert.match(browser.sharing.renderPanel(), /aria-pressed="true"/);
    browser.sharing.handleAction('share-helpful');
    assert.equal(browser.store.rows.get(HELPFUL_STORAGE_KEY), 'false');
    assert.match(browser.sharing.renderPanel(), /aria-pressed="false"/);
    assert.deepEqual([...browser.store.rows.keys()], [HELPFUL_STORAGE_KEY]);
  } finally { browser.restore(); }
});
