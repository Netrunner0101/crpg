# Deploying: Railway (+ optional Supabase)

The app is a small Node server (`server.js`, no dependencies) that serves the landing page, the Creator, the web player and the engine's ES modules. Everything else runs in the player's browser.

```
Browser ──► Railway (node server.js) ── static files, /health, /config.js
   │
   └──────► Supabase (optional) ── projects, published games, saves (Postgres + Row Level Security)
```

## Railway

1. **New Project → Deploy from GitHub repo** → pick this repository and the branch to deploy.
2. Railway detects Node from `package.json` and runs `npm start` (`node server.js`). `railway.json` also sets:
   - start command `node server.js`
   - health check `GET /health` (returns `{"ok":true,"storage":"local"|"supabase"}`)
   - restart on failure
3. **Settings → Networking → Generate Domain**. Railway sets `PORT`, and the server listens on `0.0.0.0:$PORT`.
4. Open the domain: the landing page links to the Creator and the sample games.

No build step, no `npm install` work (there are no dependencies), Node ≥ 20. Deploys are fast, and the server handles `SIGTERM` for zero-downtime redeploys. Text files are gzip-compressed with ETags, so repeat visits get cheap `304` answers.

Without Supabase, everything players make is stored **in their own browser** (localStorage). That works, but projects don't follow players between devices, and share links only work in the browser that made them.

## Supabase (cloud storage)

1. Create a Supabase project.
2. **SQL editor** → run [`supabase/migrations/20261130000000_crpg_init.sql`](../supabase/migrations/20261130000000_crpg_init.sql), or use `supabase db push` with the Supabase CLI. It creates:

   | Table | Holds | Who can read | Who can write |
   |---|---|---|---|
   | `projects` | Creator projects | owner | owner |
   | `games` | published games (▶ Play) | everyone with the id (`public = true`) | owner |
   | `saves` | save files | owner | owner |

   Every table has Row Level Security on. `owner` defaults to `auth.uid()`, so the browser can never write someone else's rows. Rows are size-limited (5 MB projects/games, 2 MB saves).
3. **Authentication → Sign In / Providers → enable "Allow anonymous sign-ins".** Players get an anonymous account automatically: no login screen, but every row still has an owner. (Consider enabling CAPTCHA or rate limits for anonymous sign-ins in production.)
4. **Project Settings → API**: copy the **Project URL** and the **anon / public** key.
5. In **Railway → your service → Variables** add:

   ```
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_ANON_KEY=<anon public key>
   ```

   Never use the `service_role` key here: it would be sent to browsers. The anon key is designed to be public; Row Level Security protects the data.
6. Redeploy. `/health` now reports `"storage":"supabase"`, the Creator's badge shows **☁ saved to the cloud**, and ▶ Play gives a **share link** anyone can open.

### How it fits together

- `server.js` publishes the two public settings at `/config.js` (`window.CRPG_CONFIG`).
- `src/storage/Store.js` picks the backend: `SupabaseStore` (REST: `/auth/v1`, `/rest/v1`, no SDK needed) when configured, otherwise `LocalStore` (browser). The Creator and the player only use `store.get / put / list / remove`, so adding more data later (player profiles, a public game gallery, leaderboards) means adding a table and a kind, not rewriting the UI.
- Anonymous users can later be upgraded to email/OAuth accounts in Supabase Auth without losing their rows (same user id).

## Local run

```bash
npm start
```

Open <http://localhost:8080>. To test the Supabase setup locally, copy `.env.example` to `.env`, fill it in, and run:

```bash
node --env-file=.env server.js
```

## Checklist

- [ ] `npm test` passes (67 tests, including the server and storage)
- [ ] Railway domain shows the landing page; `/health` returns `ok`
- [ ] (Supabase) migration applied, anonymous sign-ins on, both variables set; Creator badge says ☁
- [ ] (Supabase) ▶ Play → share link opens in a private window
