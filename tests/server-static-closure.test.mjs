import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApp } from '../server/app.mjs';

const attributes = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/g)]
  .map(([, name, , value]) => [name.toLowerCase(), value]));

function staticImports(source) {
  // The checked-in modules use static ESM declarations. This also covers a
  // future default/namespace/side-effect import or an export-from declaration.
  return [...source.matchAll(/^\s*(?:import|export)\s+(?:[^;'"`]*?\s+from\s*)?(["'])([^"']+)\1\s*;?/gm)]
    .map(match => match[2]);
}

test('default static server serves the application ESM closure and every linked stylesheet with exact bytes and MIME', async t => {
  // Use the real default dist directory: temporary fixtures cannot detect a new
  // application dependency omitted from the server's explicit static allowlist.
  const app = createApp({ origin: 'http://127.0.0.1:0' });
  t.after(() => app.close());
  await app.listen({ port: 0 });
  const root = new URL('/', app.origin);
  const indexResponse = await fetch(root, { redirect: 'manual' });
  assert.equal(indexResponse.status, 200);
  assert.match(indexResponse.headers.get('content-type'), /^text\/html(?:;|$)/);
  const html = await indexResponse.text();
  const entries = [...html.matchAll(/<script\b[^>]*>/gi)].map(match => attributes(match[0]))
    .filter(attrs => attrs.type === 'module' && attrs.src).map(attrs => new URL(attrs.src, root));
  const styles = [...html.matchAll(/<link\b[^>]*>/gi)].map(match => attributes(match[0]))
    .filter(attrs => attrs.rel === 'stylesheet' && attrs.href).map(attrs => new URL(attrs.href, root));
  assert.ok(entries.some(url => url.pathname === '/app.mjs'), 'the real application module must be discovered from index.html');
  assert.ok(styles.length > 0, 'linked stylesheets must be discovered from index.html');

  async function served(url, mime) {
    assert.equal(url.origin, root.origin, 'this regression must not fetch external services');
    assert.equal(url.search, '', 'the checked-in static entry uses an exact file URL');
    const response = await fetch(url, { redirect: 'manual' });
    assert.equal(response.status, 200, `${url.pathname} must be served, not hidden by the allowlist`);
    assert.match(response.headers.get('content-type'), mime, `${url.pathname} MIME`);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const bytes = Buffer.from(await response.arrayBuffer());
    const expected = await readFile(new URL('../dist' + url.pathname, import.meta.url));
    assert.deepEqual(bytes, expected, `${url.pathname} must be its actual source, not a fallback response`);
    return bytes.toString('utf8');
  }

  const pending = [...entries], visited = new Set();
  while (pending.length) {
    const url = pending.shift();
    if (visited.has(url.href)) continue;
    assert.ok(visited.size < 128, 'bounded static module closure');
    assert.ok(url.pathname.endsWith('.mjs'), 'application ESM import must resolve to a local module');
    visited.add(url.href);
    const source = await served(url, /^(?:text|application)\/javascript(?:;|$)/);
    for (const specifier of staticImports(source)) {
      assert.match(specifier, /^\.\.?\//, 'application imports remain relative local assets');
      pending.push(new URL(specifier, url));
    }
  }
  for (const url of styles) await served(url, /^text\/css(?:;|$)/);
  t.diagnostic(`Verified ${visited.size} application modules and ${styles.length} linked stylesheets through the default HTTP server.`);
});
