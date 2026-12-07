// Takes the website's screenshots from the real game (production build) and a local room server.
//   npm run build && npm run build:server && npm run site:shots
// Needs Playwright's Chromium (or PW_CHROME_PATH) and python3 with Pillow for the device frames.
import { chromium, devices } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const TMP = '/tmp/capycafe-shots';
mkdirSync(TMP, { recursive: true });
const GAME = 'http://localhost:4179/';
const WS = 'ws://localhost:8799';

// Own process groups, so cleanup also stops the children npx starts.
const kids = [
  spawn('node', ['server/dist/index.js'], { env: { ...process.env, PORT: '8799' }, stdio: 'ignore', detached: true }),
  spawn('npx', ['vite', 'preview', '--port', '4179', '--strictPort', '--outDir', 'dist/play', '--bypass-lock'], { stdio: 'ignore', detached: true }),
];
const cleanup = () =>
  kids.forEach((k) => {
    try {
      process.kill(-k.pid);
    } catch {
      /* already gone */
    }
  });
process.on('exit', cleanup);
await new Promise((r) => setTimeout(r, 2500));

const decorated = {
  version: 1,
  coins: 87,
  owned: ['counter-turquoise', 'stools-rainbow', 'plants-hibiscus', 'bunting-fruit', 'lamps-string', 'poster-volcano', 'stools-coral', 'lamps-gem'],
  equipped: { counter: 'counter-turquoise', stools: 'stools-rainbow', plants: 'plants-hibiscus', bunting: 'bunting-fruit', lamps: 'lamps-string', poster: 'poster-volcano' },
  claimedPayouts: [],
  tutorialDone: true,
  muted: true,
  music: false,
  stats: { shifts: 3, orders: 18, tipsEarned: 120 },
};

const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });
const noWebkit = (name) => {
  const { defaultBrowserType, ...rest } = devices[name];
  return rest;
};

async function context(device, save) {
  const ctx = await browser.newContext({ ...device, reducedMotion: 'reduce' });
  if (save) await ctx.addInitScript((s) => localStorage.setItem('capycafe.save', JSON.stringify(s)), save);
  await ctx.addInitScript(() => localStorage.setItem('capycafe.homeTipDismissed', '1'));
  return ctx;
}

async function greetAll(p) {
  for (;;) {
    const b = p.locator('.customer-btn[aria-label^="Greet"]').first();
    if (!(await b.count())) return;
    await b.click({ force: true });
    await p.waitForTimeout(150);
  }
}

// --- iPad landscape: blend, serve, decorate --------------------------------
{
  const ctx = await context({ viewport: { width: 1180, height: 760 }, deviceScaleFactor: 1.5, hasTouch: true }, decorated);
  const p = await ctx.newPage();
  await p.goto(GAME);
  await p.getByRole('button', { name: 'Play Solo' }).click();
  await p.getByRole('button', { name: /Relaxed Shift/ }).click();
  await greetAll(p);
  await p.locator('[data-action="tab"][data-station="blender"]').click();
  const ticket = p.locator('[data-action="ticket"]').first();
  await ticket.click();
  const ings = (await ticket.getAttribute('data-ings')).split(',');
  for (const i of ings.slice(0, -1)) await p.locator(`[data-ing="${i}"]`).click();
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${TMP}/blend.png` });
  await p.locator(`[data-ing="${ings.at(-1)}"]`).click();
  await p.locator('[data-action="blend"]').click();
  await p.waitForTimeout(1700);
  await p.locator('[data-action="tab"][data-station="counter"]').click();
  await p.locator('[data-drink]').first().click();
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${TMP}/serve.png` });
  await p.goto(GAME);
  await p.getByRole('button', { name: 'Decorate Café' }).click();
  await p.getByRole('button', { name: 'Preview Party Pennants in the café' }).click();
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${TMP}/decorate.png` });
  await ctx.close();
}

// --- Phones: menu, guided first order, results -------------------------------
{
  const ctx = await context(noWebkit('iPhone 13'));
  const p = await ctx.newPage();
  await p.goto(GAME);
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${TMP}/phone-menu.png` });
  await p.getByRole('button', { name: 'Play Solo' }).tap();
  await p.getByRole('button', { name: /Relaxed Shift/ }).tap();
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${TMP}/phone-guided.png` });
  await p.locator('.customer-btn').first().tap({ force: true });
  await p.locator('[data-action="tab"][data-station="blender"]').tap({ force: true });
  await p.locator('[data-ing="strawberry"]').tap({ force: true });
  await p.locator('[data-ing="ice"]').tap({ force: true });
  await p.locator('[data-action="blend"]').tap({ force: true });
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${TMP}/phone-hint.png` });
  await ctx.close();
}

// --- Co-op: host phone in the lobby, guest iPad at the counter ----------------
{
  const host = await context(noWebkit('iPhone 13'), decorated);
  const guest = await context(noWebkit('iPad Mini'), { ...decorated, equipped: { counter: 'counter-turquoise' } });
  const a = await host.newPage();
  const b = await guest.newPage();
  await a.goto(`${GAME}?server=${encodeURIComponent(WS)}`);
  await a.getByRole('button', { name: 'Play With Friends' }).tap();
  await a.getByRole('button', { name: 'Create a Café Room' }).tap();
  const code = (await a.locator('.code').getAttribute('aria-label')).replace('Room code', '').replace(/\s/g, '');
  await b.goto(`${GAME}?server=${encodeURIComponent(WS)}`);
  await b.getByRole('button', { name: 'Play With Friends' }).tap();
  await b.locator('.code-input').fill(code);
  await b.getByRole('button', { name: 'Join' }).tap();
  await a.waitForTimeout(600);
  await a.screenshot({ path: `${TMP}/coop-lobby.png` });
  await a.getByRole('button', { name: /Start shift/ }).tap();
  await b.waitForTimeout(500);
  await greetAll(b);
  await a.waitForTimeout(400);
  const t = a.locator('[data-action="ticket"]').first();
  await t.tap({ force: true });
  for (const i of (await t.getAttribute('data-ings')).split(',')) await a.locator(`[data-ing="${i}"]`).tap({ force: true });
  await a.locator('[data-action="blend"]').tap({ force: true });
  await a.locator('[data-action="bell"]').first().tap({ force: true }).catch(() => {});
  await b.waitForTimeout(1800);
  await b.screenshot({ path: `${TMP}/coop-counter.png` });
  await a.screenshot({ path: `${TMP}/coop-blender.png` });
  await host.close();
  await guest.close();
}

await browser.close();
cleanup();
execFileSync('python3', ['tools/site-compose.py', TMP], { stdio: 'inherit' });
