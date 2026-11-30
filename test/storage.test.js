// Storage backends: memory, browser localStorage, and Supabase (against a fake Supabase).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, LocalStore, SupabaseStore, createStore } from '../src/index.js';

/** Minimal Storage (localStorage) implementation. */
class FakeStorage {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

async function contract(store) {
  assert.equal(await store.get('projects', 'nope'), null);
  await store.put('projects', 'p1', { name: 'A', n: 1 }, { name: 'A', ruleset: 'heroic' });
  await store.put('projects', 'p2', { name: 'B' }, { name: 'B', ruleset: 'pool' });
  await store.put('saves', 's1', { x: 1 });
  assert.deepEqual(await store.get('projects', 'p1'), { name: 'A', n: 1 });
  const list = await store.list('projects');
  assert.deepEqual(list.map((r) => r.id).sort(), ['p1', 'p2']);
  assert.ok(list.every((r) => !('data' in r)), 'list returns metadata only');
  await store.put('projects', 'p1', { name: 'A', n: 2 }, { name: 'A2' });
  assert.equal((await store.get('projects', 'p1')).n, 2);
  await store.remove('projects', 'p1');
  assert.equal(await store.get('projects', 'p1'), null);
  await assert.rejects(store.put('secrets', 'x', {}), /Unknown storage kind/);
}

test('MemoryStore follows the storage contract', async () => contract(new MemoryStore()));
test('LocalStore follows the storage contract', async () => contract(new LocalStore({ storage: new FakeStorage() })));

test('createStore picks Supabase only when both settings are present', () => {
  assert.equal(createStore({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k' }, { fetch: async () => {}, sessionStorage: new FakeStorage() }).kind, 'supabase');
  assert.equal(createStore({ supabaseUrl: 'https://x.supabase.co' }).kind, 'memory'); // no localStorage in Node
  assert.equal(createStore(undefined).kind, 'memory');
});

/** A tiny fake of Supabase's Auth + PostgREST endpoints, enough to check our requests. */
function fakeSupabase() {
  const calls = [];
  const rows = { projects: [], games: [], saves: [] };
  let tokenN = 0;
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const headers = init.headers ?? {};
    calls.push({ method: init.method ?? 'GET', path: u.pathname + u.search, headers, body: init.body ? JSON.parse(init.body) : undefined });
    assert.equal(headers.apikey, 'anon-key', 'every request carries the anon key');
    if (u.pathname === '/auth/v1/signup') return json(200, { access_token: `tok${++tokenN}`, refresh_token: 'ref', expires_in: 3600, user: { id: 'user-1' } });
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: `tok${++tokenN}`, refresh_token: 'ref2', expires_in: 3600, user: { id: 'user-1' } });
    assert.match(headers.Authorization, /^Bearer tok\d+$/, 'REST calls are authenticated');
    const table = u.pathname.replace('/rest/v1/', '');
    const id = u.searchParams.get('id')?.replace(/^eq\./, '');
    const method = init.method ?? 'GET';
    if (method === 'POST') {
      const body = JSON.parse(init.body);
      const i = rows[table].findIndex((r) => r.id === body.id);
      const row = { ...body, owner: 'user-1', updated_at: new Date().toISOString() };
      if (i >= 0) rows[table][i] = row; else rows[table].push(row);
      return json(201, null);
    }
    if (method === 'DELETE') { rows[table] = rows[table].filter((r) => r.id !== id); return { ok: true, status: 204, json: async () => null }; }
    const found = id ? rows[table].filter((r) => r.id === id) : rows[table];
    const select = u.searchParams.get('select').split(',');
    return json(200, found.map((r) => Object.fromEntries(select.map((k) => [k, r[k]]))));
  };
  return { fetch, calls, rows };
}

test('SupabaseStore: anonymous sign-in, authenticated REST calls, upserts, contract', async () => {
  const sb = fakeSupabase();
  const session = new FakeStorage();
  const store = new SupabaseStore({ url: 'https://demo.supabase.co/', anonKey: 'anon-key', fetch: sb.fetch, sessionStorage: session });
  await contract(store);
  const signups = sb.calls.filter((c) => c.path === '/auth/v1/signup');
  assert.equal(signups.length, 1, 'signs in once and reuses the session');
  const upsert = sb.calls.find((c) => c.method === 'POST' && c.path.startsWith('/rest/v1/projects'));
  assert.equal(upsert.path, '/rest/v1/projects?on_conflict=id');
  assert.match(upsert.headers.Prefer, /resolution=merge-duplicates/);
  assert.deepEqual(Object.keys(upsert.body).sort(), ['data', 'id', 'name', 'ruleset'], 'owner is set by the database, not the client');
  const saveUpsert = sb.calls.find((c) => c.method === 'POST' && c.path.startsWith('/rest/v1/saves'));
  assert.equal(saveUpsert.path, '/rest/v1/saves?on_conflict=owner,id');
  assert.ok(JSON.parse(session.getItem('crpg:supabase-session')).access_token, 'session persisted');
});

test('SupabaseStore refreshes an expired session instead of creating a new user', async () => {
  const sb = fakeSupabase();
  const session = new FakeStorage();
  session.setItem('crpg:supabase-session', JSON.stringify({ access_token: 'old', refresh_token: 'ref', expires_at: 1, user_id: 'user-1' }));
  const store = new SupabaseStore({ url: 'https://demo.supabase.co', anonKey: 'anon-key', fetch: sb.fetch, sessionStorage: session });
  await store.put('games', 'g1', { id: 'game' }, { name: 'G' });
  assert.ok(sb.calls.some((c) => c.path === '/auth/v1/token?grant_type=refresh_token'));
  assert.ok(!sb.calls.some((c) => c.path === '/auth/v1/signup'));
  assert.deepEqual(await store.get('games', 'g1'), { id: 'game' });
});

test('SupabaseStore reports errors clearly', async () => {
  const store = new SupabaseStore({
    url: 'https://demo.supabase.co', anonKey: 'anon-key', sessionStorage: new FakeStorage(),
    fetch: async () => ({ ok: false, status: 422, json: async () => ({ msg: 'Anonymous sign-ins are disabled' }) }),
  });
  await assert.rejects(store.get('games', 'x'), /Anonymous sign-ins are disabled/);
});
