# Deploying Capy Café

Nothing here has been run. These are the steps for when you're ready. Both parts can run on free tiers.

## 1. Website and game on GitHub Pages

`.github/workflows/pages.yml` tests, builds and publishes `dist/` (website at the root, game at `/play/`) on every push to `main`. It's switched on in **Settings → Pages → Source: GitHub Actions**. The build uses relative URLs, so it works at `https://tinymana.github.io/Capycafe/` or on a custom domain (add a `site/CNAME` file with the domain).

## 2. Room service

This is a plain Node process that speaks WebSocket on `PORT` and answers `GET /healthz`. Any host with WebSocket support works, such as Render, Fly.io or Railway.

**Render (free plan), using the blueprint in `render.yaml`:** render.com → New → Blueprint → pick this repo → Apply. It sleeps after 15 idle minutes and wakes on the first connection (the first player may wait up to a minute). To redeploy it with every push, copy the service's Deploy Hook URL into a repository secret named `RENDER_DEPLOY_HOOK`.

The same settings by hand:

| Setting | Value |
| --- | --- |
| Build command | `npm ci && npm run build:server` |
| Start command | `npm run start:server` |
| Health check path | `/healthz` |
| Env `ALLOWED_ORIGINS` | `https://tinymana.github.io` (comma-separate more origins, e.g. a custom domain) |
| Env `TRUST_PROXY` | `1` (so join rate limits use the real client IP) |

Optional: set `PAUSE_MS` to change the reconnect window (default 45000).

Rooms live in memory. A restart or redeploy closes open rooms, and players see "The room has closed… the server may have restarted" and go back to the menu.

## 3. Connect the two

Set the repository variable **`CAPYCAFE_ROOM_SERVER_URL`** (Settings → Secrets and variables → Actions → Variables) to the server's `wss://` address and re-run the Pages workflow. Or put it in `public/config.json`, which wins over the variable:

```json
{ "roomServerUrl": "wss://your-room-service.onrender.com" }
```

To test an address without redeploying, open the game with `?server=wss://your-room-service.onrender.com`.

## 4. Top Smoothie Shops leaderboard (Supabase)

The leaderboard lives in the studio's existing **tiny-mana-jams** Supabase project (no new paid service). The schema is in `supabase/migrations/20261207000000_capycafe_shops.sql` and is already applied there. The game calls two RPC functions with the project's publishable key (set in `src/leaderboard.ts`): `capycafe_submit_day` and `capycafe_board`. Tables have RLS on and no grants to `anon`, so the functions are the only way in.

To move it to another project: run the migration there and change `SUPABASE_URL` / `SUPABASE_KEY` in `src/leaderboard.ts`. If Supabase is unreachable, finished days stay queued on the device and are sent next time.
