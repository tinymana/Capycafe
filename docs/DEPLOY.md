# Deploying Capy Café

Nothing here has been run. These are the steps for when you're ready. Both parts can run on free tiers.

## 1. Frontend on GitHub Pages

The build uses relative asset URLs (`base: './'`), so it works from `https://tinymana.github.io/Capycafe/` or a custom domain.

**Option A: GitHub Actions.** Create `.github/workflows/pages.yml`:

```yaml
name: Deploy to Pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: github-pages
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with: { path: dist }
      - uses: actions/deploy-pages@v4
```

Then go to **Settings → Pages → Source: GitHub Actions**.

**Option B: by hand.** Run `npm run build` and publish the `dist/` folder to any static host.

## 2. Room service

This is a plain Node process that speaks WebSocket on `PORT` and answers `GET /healthz`. Any host with WebSocket support works, such as Render, Fly.io or Railway.

Example for a **Render web service** (free plan; it sleeps when idle and wakes on the first connection):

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

Edit `dist/config.json` (or `public/config.json` before building):

```json
{ "roomServerUrl": "wss://your-room-service.onrender.com" }
```

To test an address without redeploying, open the game with `?server=wss://your-room-service.onrender.com`.
