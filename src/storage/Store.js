/**
 * Storage for things players and creators make: Creator projects, published
 * games and save files. One small async interface, three backends:
 *
 *   MemoryStore    tests, Node scripts
 *   LocalStore     the browser's localStorage (default; works offline)
 *   SupabaseStore  a Supabase project (Postgres + Row Level Security), chosen
 *                  automatically when the server provides SUPABASE_URL and
 *                  SUPABASE_ANON_KEY. Players are signed in anonymously, so
 *                  every row belongs to someone without a login screen.
 *
 *   const store = createStore(window.CRPG_CONFIG);
 *   await store.put('projects', id, project, { name, ruleset });
 *   const project = await store.get('projects', id);
 *   const rows = await store.list('projects');   // [{ id, name, ruleset, updated_at }]
 *
 * Kinds: 'projects' (private), 'games' (readable by anyone with the id, for
 * share links), 'saves' (private). See supabase/migrations for the tables.
 */

export const KINDS = ['projects', 'games', 'saves'];

function checkKind(kind) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown storage kind "${kind}" (use ${KINDS.join(', ')})`);
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ====================================================================== memory
export class MemoryStore {
  constructor() {
    this.kind = 'memory';
    this.rows = new Map();
  }

  async get(kind, id) {
    checkKind(kind);
    return structuredClone(this.rows.get(`${kind}:${id}`)?.data ?? null);
  }

  async put(kind, id, data, meta = {}) {
    checkKind(kind);
    this.rows.set(`${kind}:${id}`, { id, name: meta.name ?? null, ruleset: meta.ruleset ?? null, updated_at: new Date().toISOString(), data: structuredClone(data) });
    return id;
  }

  async list(kind) {
    checkKind(kind);
    return [...this.rows.entries()].filter(([k]) => k.startsWith(`${kind}:`))
      .map(([, { data, ...row }]) => row).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async remove(kind, id) {
    checkKind(kind);
    this.rows.delete(`${kind}:${id}`);
  }
}

// ====================================================================== browser localStorage
export class LocalStore {
  constructor({ storage = globalThis.localStorage, prefix = 'crpg:' } = {}) {
    this.kind = 'local';
    this.storage = storage;
    this.prefix = prefix;
  }

  key(kind, id) { return `${this.prefix}${kind}:${id}`; }

  async get(kind, id) {
    checkKind(kind);
    try {
      const raw = this.storage.getItem(this.key(kind, id));
      return raw ? JSON.parse(raw).data : null;
    } catch { return null; }
  }

  async put(kind, id, data, meta = {}) {
    checkKind(kind);
    const row = { id, name: meta.name ?? null, ruleset: meta.ruleset ?? null, updated_at: new Date().toISOString(), data };
    this.storage.setItem(this.key(kind, id), JSON.stringify(row)); // throws if storage is full or blocked
    return id;
  }

  async list(kind) {
    checkKind(kind);
    const out = [];
    try {
      for (let i = 0; i < this.storage.length; i++) {
        const k = this.storage.key(i);
        if (!k?.startsWith(`${this.prefix}${kind}:`)) continue;
        try {
          const { data, ...row } = JSON.parse(this.storage.getItem(k));
          out.push(row);
        } catch { /* skip a corrupt entry */ }
      }
    } catch { return []; }
    return out.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  }

  async remove(kind, id) {
    checkKind(kind);
    try { this.storage.removeItem(this.key(kind, id)); } catch { /* ignore */ }
  }
}

// ====================================================================== Supabase (REST, no SDK needed)
export class SupabaseStore {
  /**
   * @param {object} o
   * @param {string} o.url       https://<project>.supabase.co
   * @param {string} o.anonKey   the anon/public key (never the service_role key)
   * @param {Function} [o.fetch] fetch implementation (injectable for tests)
   * @param {Storage} [o.sessionStorage] where to keep the session (default localStorage)
   */
  constructor({ url, anonKey, fetch = globalThis.fetch?.bind(globalThis), sessionStorage = globalThis.localStorage } = {}) {
    if (!url || !anonKey) throw new Error('SupabaseStore needs url and anonKey');
    this.kind = 'supabase';
    this.url = url.replace(/\/+$/, '');
    this.anonKey = anonKey;
    this.fetch = fetch;
    this.sessionStorage = sessionStorage;
    this.sessionKey = 'crpg:supabase-session';
    this.session = null;
    try { this.session = JSON.parse(sessionStorage?.getItem(this.sessionKey) ?? 'null'); } catch { this.session = null; }
  }

  saveSession(s) {
    this.session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? Math.floor(Date.now() / 1000) + (s.expires_in ?? 3600), user_id: s.user?.id ?? this.session?.user_id } : null;
    try {
      if (this.session) this.sessionStorage?.setItem(this.sessionKey, JSON.stringify(this.session));
      else this.sessionStorage?.removeItem(this.sessionKey);
    } catch { /* storage blocked: session lasts for this page only */ }
  }

  async auth(path, body) {
    const res = await this.fetch(`${this.url}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: this.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Supabase auth failed (${res.status}): ${json.msg ?? json.error_description ?? json.message ?? 'unknown error'}`);
    return json;
  }

  /** A valid access token: reuse, refresh, or sign in anonymously. */
  async token() {
    const now = Math.floor(Date.now() / 1000);
    if (this.session?.access_token && this.session.expires_at - 60 > now) return this.session.access_token;
    if (this.session?.refresh_token) {
      try {
        this.saveSession(await this.auth('token?grant_type=refresh_token', { refresh_token: this.session.refresh_token }));
        return this.session.access_token;
      } catch { this.saveSession(null); }
    }
    // requires "Allow anonymous sign-ins" in Supabase → Authentication → Sign In / Providers
    this.saveSession(await this.auth('signup', {}));
    return this.session.access_token;
  }

  async rest(path, { method = 'GET', body, prefer } = {}) {
    const headers = { apikey: this.anonKey, Authorization: `Bearer ${await this.token()}`, 'Content-Type': 'application/json' };
    if (prefer) headers.Prefer = prefer;
    const res = await this.fetch(`${this.url}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`Supabase ${method} ${path.split('?')[0]} failed (${res.status}): ${err.message ?? 'unknown error'}`);
    }
    return res.status === 204 ? null : res.json().catch(() => null);
  }

  async get(kind, id) {
    checkKind(kind);
    const rows = await this.rest(`${kind}?id=eq.${encodeURIComponent(id)}&select=data&limit=1`);
    return rows?.[0]?.data ?? null;
  }

  async put(kind, id, data, meta = {}) {
    checkKind(kind);
    const row = { id, name: meta.name ?? null, ruleset: meta.ruleset ?? null, data };
    // owner defaults to auth.uid() in the database; upsert on the primary key
    const conflict = kind === 'saves' ? 'owner,id' : 'id';
    await this.rest(`${kind}?on_conflict=${conflict}`, { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
    return id;
  }

  async list(kind) {
    checkKind(kind);
    // RLS limits this to your own rows (games: your own, via the owner filter)
    const uid = this.session?.user_id ?? (await this.token(), this.session?.user_id);
    const owner = uid ? `&owner=eq.${uid}` : '';
    return (await this.rest(`${kind}?select=id,name,ruleset,updated_at${owner}&order=updated_at.desc`)) ?? [];
  }

  async remove(kind, id) {
    checkKind(kind);
    await this.rest(`${kind}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', prefer: 'return=minimal' });
  }
}

// ====================================================================== factory
/**
 * Pick a backend from the public config the server provides (`/config.js`).
 * Falls back to LocalStore (browser) or MemoryStore (no localStorage).
 */
export function createStore(config = globalThis.CRPG_CONFIG, opts = {}) {
  if (config?.supabaseUrl && config?.supabaseAnonKey) {
    return new SupabaseStore({ url: config.supabaseUrl, anonKey: config.supabaseAnonKey, ...opts });
  }
  try {
    if (globalThis.localStorage) {
      const probe = '__crpg_probe__';
      globalThis.localStorage.setItem(probe, '1');
      globalThis.localStorage.removeItem(probe);
      return new LocalStore(opts);
    }
  } catch { /* blocked: fall through */ }
  return new MemoryStore();
}
