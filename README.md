# Capy Café

A Capy Club browser game: run a tropical smoothie stand together. One player **blends**, the other **serves**, and you spend your tips **decorating** the café. Built for playing on an iPhone and an iPad mini side by side, and it also works on desktop.

- **Play Solo** switches between the Blender and the Counter with two big tabs. Pick **Relaxed Shift** (no timer, no supplies) or **Run the Shop**. Works on the static build with no server.
- **Play With Friends** opens a private room with a 4-letter code. No accounts, no chat, no public room list.
- **Decorate Café** has 13 items (stools, plants, bunting, counter paint, lamps and posters). Each one is unlocked forever once bought.

Capy and his partner are the **Capy Kart** low-poly capybara, rendered from the same 3D model (see [docs/ASSETS.md](docs/ASSETS.md)).

**On phones and tablets** it plays full screen from the home screen (Safari: Share → Add to Home Screen; Android shows an install button on the menu). Quick taps never zoom, long-presses don't pop up copy menus, the screen stays awake during a shift and in the co-op lobby, sound starts on the first tap, and Android phones give a small buzz for tips, mistakes and the partner's bell. The iPhone's silent switch also mutes the game.

## Run the Shop

An optional mode for a bit of challenge. The relaxed shift stays the default and is unchanged.

- **Patience.** Each customer has a ring around their picture that drains green → yellow → red (and a 😊 → 😐 → 😠 face). Greeting adds a few seconds. When it runs out the customer leaves and posts a 1-star review. Patience starts at about a minute and shrinks a little each day, never below 34 seconds.
- **Reviews and rating.** Served drinks earn 2–5 stars depending on how much patience was left. The shop rating is the average of the last 50 reviews.
- **Money.** Each smoothie sells for 8–11 coins plus a tip that grows with the stars. Every ingredient tap uses one unit of stock; crates of 5 are bought between days on the Restock screen, from the same wallet as décor. If a shop can't afford anything, the piggy bank gives a free starter crate set.
- **Days.** A day is 8 orders (up to 12 on later days). The results screen shows sales, tips, supplies used and profit, plus the day's reviews.
- **Names.** Shops are named by picking one word from each of three fixed lists (e.g. "Sunny Mango Café"). There is no free text anywhere.
- **Co-op.** The host picks Relaxed or Shop in the lobby. A shop day uses the host's shop, stock and day number; only the host's shop gets the day's stats, while both players get the coins.
- **Pause.** The ⏸ button freezes patience timers (solo and co-op). Switching apps pauses a solo shift automatically.

### Top Smoothie Shops leaderboard

Finished shop days are sent to two `SECURITY DEFINER` functions in the studio's Supabase project (`capycafe_submit_day`, `capycafe_board`); tables have RLS on and no direct access. A device gets a random shop id and secret the first time it syncs; the server stores only a hash of the secret. Each day is sent once per payout id, queued if offline, and sanity-checked (counts, stars, profit range, rate limit). Shops need 10 reviews before they appear in the ⭐ Top rated list; 🪙 Cash flow ranks total profit. Nothing personal is sent: just the three word numbers and the day's numbers.

## Relaxed Shift

A casual shift is 6 orders with at most 2 customers at a time, and there is no timer. A wrong recipe or a drink handed to the wrong customer gets a friendly hint and costs nothing. The very first order is guided one step at a time.

## Website

`site/` is the public website (landing page, crew, menu, roadmap and dev notes), built the same way as the Capy Kart and Capy Fish sites. `npm run build` puts the website at `dist/` and the game at `dist/play/`. Add an entry to the top of `site/devnotes.json` with every player-facing update; the site reads it. `npm run site:shots` retakes the website's screenshots from the real game.

## Run it locally

Needs Node 20+.

```bash
npm install
npm run dev:all        # web on http://localhost:5173 and rooms on ws://localhost:8787
```

**Two-browser co-op on one computer:** open http://localhost:5173 (the dev server shows the game directly) in two windows. Use two different browsers, or one normal and one private window. In the first window choose **Play With Friends → Create a Café Room**. In the second, type the code and press **Join**. The host presses **Start shift**.

**iPhone + iPad on your Wi-Fi:** `npm run dev:all` listens on your network too. Open `http://<your-computer's-LAN-IP>:5173` on both devices. In dev mode the game connects to port 8787 on the same host automatically.

Solo only: `npm run dev`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev:all` | Vite dev server + room service with reload |
| `npm run build` | Typecheck and build the website into `dist/` and the game into `dist/play/` |
| `npm run preview` | Serve the built website and game locally |
| `npm run build:server` / `npm run start:server` | Bundle and run the room service (`server/dist/index.js`) |
| `npm test` | Unit and integration tests (Vitest) |
| `npm run test:e2e` | Browser tests (Playwright). Run `npm run build && npm run build:server` first. Needs `npx playwright install chromium` once, or set `PW_CHROME_PATH` to an installed Chrome |
| `npm run check` | Typecheck, unit tests, both builds |
| `python3 scripts/prepare-audio.py <folder>` | Rebuild sound effects and music from the ElevenLabs/Suno downloads (needs ffmpeg) |
| `npm run art:capys` | Re-render the Capy Kart capys and app icons into `public/assets/` (headless Chrome) |

## Configuring online play

The game finds the room service in this order:

1. `?server=wss://…` in the page URL (remembered for that tab)
2. `roomServerUrl` in `config.json`, which sits next to `index.html` and can be edited after deploying with no rebuild
3. `VITE_ROOM_SERVER_URL` at build time
4. `ws://<host>:8787` in `npm run dev` only

If none is set, **Play With Friends** shows a clear "Online rooms are not set up yet" screen instead of a lobby. Solo and decorating still work. An `https://` page needs a `wss://` address.

Deployment steps for GitHub Pages and the room service are in [docs/DEPLOY.md](docs/DEPLOY.md). Live at https://tinymana.github.io/Capycafe/ (game at `/play/`) with rooms on Render.

## Saves are per device

Each device keeps its own wallet, owned décor, equipped décor and shop (name, stock, stats, leaderboard id) in `localStorage` (key `capycafe.save`, versioned, with step-by-step migrations in `src/save.ts`). That means:

- In co-op, **both players get the full tip total** in their own wallet.
- During an online shift, everyone sees the **host's** café décor.
- Every shift has a unique payout id. A device credits each id once, so reconnecting or reopening the results screen never pays twice.
- Clearing site data, private browsing or switching browsers starts a fresh café. A corrupt save, or one from a newer version, is kept under `capycafe.save.backup` instead of being thrown away.

## How it fits together

```
shared/   game rules (one reducer), recipes, décor catalog, network protocol — used by both sides
src/      browser app: screens, SVG art kit, WebSocket client, local save, synth sound effects
server/   Node WebSocket room service (authoritative): rooms.ts is the logic, index.ts the transport
tests/    Vitest: rules, save/purchases/migration, rooms, real-socket reconnect
e2e/      Playwright: solo shift, two-browser co-op shift, layouts, touch play on emulated iPhone / iPad / Android
tools/    capy-render: Capy Kart's capybara model and the script-side renderer for the café capys
```

Online, the server owns the order queue, accepted moves, station ownership and payouts. Clients check each move locally first for instant feedback. Each move carries an id, so a move resent after a reconnect is applied at most once. Every client gets a private reconnect token that is separate from the invite code. A dropped player pauses the shift for 45 seconds. If they don't return, the shift ends early and the tips earned so far still pay out.

## Controls

Every control is a large tap target or a keyboard-focusable button, and nothing needs dragging. Shortcuts: **S** switch station (solo), **1–6** ingredients, **B** blend, **X** clear, **G** greet, **D** pick up the next drink, **1/2** serve the customer in that spot. **M** sound effects, **N** music. Sound starts only after your first tap. Animations are reduced when the device asks for reduced motion.

Music and sound effects are the CD-supplied Suno songs and ElevenLabs recordings: each screen has its own song, and the 🎵 and 🔊 buttons switch music and effects separately. Art and audio credits and the asset map are in [docs/ASSETS.md](docs/ASSETS.md).
