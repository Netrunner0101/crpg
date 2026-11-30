// The production server (Railway): pages, health, config, safety, caching.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, resolvePath, publicConfig } from '../server.js';

let server;
let base;
before(async () => {
  server = createApp({ env: { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_ANON_KEY: 'anon-123', SUPABASE_SERVICE_ROLE_KEY: 'secret-never-sent' } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

test('serves the landing page, the Creator, the player and engine modules', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/tools/creator/', 'text/html'], ['/examples/web/', 'text/html'],
    ['/src/index.js', 'text/javascript'], ['/rulesets/heroic.js', 'text/javascript'], ['/examples/adventure/ashfall.json', 'application/json'],
    ['/games/endoftheworld/web/', 'text/html'], ['/games/endoftheworld/content/core.json', 'application/json']]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.ok(res.headers.get('content-type').startsWith(type), `${path}: ${res.headers.get('content-type')}`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  }
});

test('redirects folders to a trailing slash', async () => {
  const res = await fetch(`${base}/tools/creator?x=1`, { redirect: 'manual' });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/tools/creator/?x=1');
});

test('/health answers for Railway', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, storage: 'supabase' });
});

test('/config.js exposes only the public Supabase settings', async () => {
  const body = await (await fetch(`${base}/config.js`)).text();
  assert.match(body, /window\.CRPG_CONFIG = /);
  assert.match(body, /demo\.supabase\.co/);
  assert.match(body, /anon-123/);
  assert.ok(!body.includes('secret-never-sent'));
  assert.deepEqual(publicConfig({}), { supabaseUrl: null, supabaseAnonKey: null, storage: 'local' });
});

test('never serves tests, dotfiles, server code or paths outside the public folders', async () => {
  for (const path of ['/test/server.test.js', '/.git/config', '/server.js', '/package.json', '/.env', '/src/../server.js',
    '/src/%2e%2e/server.js', '/..%2fserver.js', '/src/.hidden', '/docs/../../etc/passwd']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 404, path);
  }
  assert.equal(resolvePath('/src/%00x'), null);
});

test('compresses text and answers 304 for unchanged files', async () => {
  const res = await fetch(`${base}/src/core/Engine.js`, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  const etag = res.headers.get('etag');
  assert.ok(etag);
  const again = await fetch(`${base}/src/core/Engine.js`, { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
});

test('rejects methods other than GET/HEAD', async () => {
  const res = await fetch(`${base}/`, { method: 'POST' });
  assert.equal(res.status, 405);
});
