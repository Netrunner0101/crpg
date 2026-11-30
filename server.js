#!/usr/bin/env node
/**
 * Production web server (Railway, Render, Fly, any Node host). No dependencies.
 *
 *   PORT                 port to listen on (Railway sets this)        default 8080
 *   HOST                 interface                                     default 0.0.0.0
 *   SUPABASE_URL         optional: https://<project>.supabase.co
 *   SUPABASE_ANON_KEY    optional: the project's anon/public key (safe for browsers;
 *                        Row Level Security protects the data). NEVER the service_role key.
 *
 * Serves the landing page, the Creator, the web player, and the engine's ES modules.
 * Tests, dotfiles and anything outside the public folders are never served.
 *   GET /health      → {"ok":true}  (Railway health check)
 *   GET /config.js   → window.CRPG_CONFIG = { supabaseUrl, supabaseAnonKey }
 */
import { createServer } from 'node:http';
import { stat, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url)).replace(/[/\\]+$/, '');
/** Only these top-level folders (plus /index.html) are public. */
const PUBLIC_DIRS = new Set(['src', 'rulesets', 'examples', 'games', 'tools', 'docs']);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.json', '.css', '.md', '.svg']);
const cache = new Map(); // path → { mtimeMs, body, gz, etag }

/** Public, browser-safe configuration. */
export function publicConfig(env = process.env) {
  const supabaseUrl = env.SUPABASE_URL?.trim() || null;
  const supabaseAnonKey = env.SUPABASE_ANON_KEY?.trim() || null;
  return { supabaseUrl, supabaseAnonKey, storage: supabaseUrl && supabaseAnonKey ? 'supabase' : 'local' };
}

/** Map a URL path to a file inside a public folder, or null. */
export function resolvePath(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p === '/' || p === '/index.html') return join(ROOT, 'index.html');
  const clean = normalize(p).replace(/^([/\\])+/, '');
  const parts = clean.split(/[/\\]/);
  if (!PUBLIC_DIRS.has(parts[0]) || parts.some((x) => x.startsWith('.') || x === '..')) return null;
  const full = join(ROOT, clean);
  if (!full.startsWith(ROOT + sep) && full !== ROOT) return null;
  return full;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    ...headers,
  });
  res.end(body);
}

export function createApp({ env = process.env } = {}) {
  const config = publicConfig(env);
  const configJs = `window.CRPG_CONFIG = ${JSON.stringify(config)};\n`;

  return createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      const url = req.url ?? '/';
      if (url === '/health' || url.startsWith('/health?')) {
        return send(res, 200, JSON.stringify({ ok: true, storage: config.storage }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      }
      if (url === '/config.js' || url.startsWith('/config.js?')) {
        return send(res, 200, configJs, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      }

      let file = resolvePath(url);
      if (!file) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
      let st = await stat(file).catch(() => null);
      if (st?.isDirectory()) {
        if (!url.split('?')[0].endsWith('/')) return send(res, 301, '', { Location: `${url.split('?')[0]}/${url.includes('?') ? url.slice(url.indexOf('?')) : ''}` });
        file = join(file, 'index.html');
        st = await stat(file).catch(() => null);
      }
      if (!st?.isFile()) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });

      const ext = extname(file).toLowerCase();
      let entry = cache.get(file);
      if (!entry || entry.mtimeMs !== st.mtimeMs) {
        const body = await readFile(file);
        entry = { mtimeMs: st.mtimeMs, body, gz: COMPRESSIBLE.has(ext) ? gzipSync(body) : null, etag: `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"` };
        cache.set(file, entry);
      }
      const headers = {
        'Content-Type': TYPES[ext] ?? 'application/octet-stream',
        // code changes on every deploy: revalidate (cheap 304s thanks to the ETag)
        'Cache-Control': ext === '.png' || ext === '.jpg' || ext === '.webp' ? 'public, max-age=86400' : 'no-cache',
        ETag: entry.etag,
        Vary: 'Accept-Encoding',
      };
      if (req.headers['if-none-match'] === entry.etag) return send(res, 304, '', headers);
      const useGz = entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      if (useGz) headers['Content-Encoding'] = 'gzip';
      const body = useGz ? entry.gz : entry.body;
      headers['Content-Length'] = body.length;
      return send(res, 200, req.method === 'HEAD' ? '' : body, headers);
    } catch (err) {
      console.error(err);
      return send(res, 500, 'Server error', { 'Content-Type': 'text/plain' });
    }
  });
}

// start when run directly (node server.js / npm start)
if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const port = Number(process.env.PORT) || 8080;
  const host = process.env.HOST || '0.0.0.0';
  const server = createApp();
  server.listen(port, host, () => {
    const { storage } = publicConfig();
    console.log(`CRPG engine listening on http://${host}:${port} (storage: ${storage})`);
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown); // Railway sends SIGTERM on redeploy
  process.on('SIGINT', shutdown);
}
