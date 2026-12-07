// Run the Shop: a full solo day with an impatient customer, restocking, reviews, profit,
// and the leaderboard (Supabase calls intercepted so the test checks exactly what is sent).
import { expect, test, type Page, type Route } from '@playwright/test';
import { ONLINE_URL, blendTicket, greetAll, openTicketIds, tab, walletCoins } from './helpers';

const save = (over: object = {}) => ({
  version: 2,
  coins: 40,
  owned: ['counter-turquoise'],
  equipped: { counter: 'counter-turquoise' },
  claimedPayouts: [],
  tutorialDone: true,
  muted: true,
  music: false,
  shop: { id: null, secret: null, name: [0, 0, 0], days: 0, served: 0, left: 0, stars: [], stock: { strawberry: 5, mango: 5, banana: 5, pineapple: 5, coconut: 5, ice: 5 }, totalProfit: 0, bestDay: 0, pending: [] },
  stats: { shifts: 0, orders: 0, tipsEarned: 0 },
  ...over,
});

const board = (me: boolean) => ({
  kind: 'rating',
  top: me ? [{ name: [0, 0, 0], rating: '4.20', reviews: 10, profit: 95, bestDay: 95, days: 1, rank: 1, me: true }] : [],
  me: me ? { ratingRank: null, profitRank: 1, rating: 4.2, reviews: 8, profit: 95 } : null,
  shops: me ? 1 : 0,
});

async function seed(page: Page, data: object) {
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('capycafe.save', JSON.stringify(s));
      localStorage.setItem('capycafe.homeTipDismissed', '1');
      sessionStorage.setItem('seeded', '1');
    }
  }, data);
}

test('a shop day: restock, a customer leaves, reviews and profit, then the leaderboard', async ({ page }) => {
  const sent: Array<Record<string, unknown>> = [];
  await page.route('**/rest/v1/rpc/capycafe_submit_day', async (route: Route) => {
    sent.push(JSON.parse(route.request().postData() ?? '{}'));
    await route.fulfill({ json: board(true) });
  });
  await page.route('**/rest/v1/rpc/capycafe_board', (route) => route.fulfill({ json: board(sent.length > 0) }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install();
  await seed(page, save());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.getByRole('button', { name: 'Play Solo' }).click();
  await page.getByRole('button', { name: /Run the Shop/ }).click();
  await expect(page.getByRole('heading', { name: 'Restock' })).toBeVisible();
  await expect(page.locator('.sign-name')).toHaveText('Sunny Mango Café');
  await page.getByRole('button', { name: /Buy a crate of 5 Mango/ }).click();
  await expect(page.locator('.restock-screen .wallet b')).toHaveText('35');
  await page.getByRole('button', { name: /Open the shop/ }).click();

  // The first customer waits too long and leaves with a 1-star review.
  await expect(page.locator('.customer')).toHaveCount(1);
  await expect(page.locator('.pat-ring')).toHaveCount(1);
  await page.clock.runFor(63_000);
  await expect(page.locator('.left-count')).toHaveText('😠1');
  await expect(page.locator('.thanks-pop.bad').first()).toContainText('left');

  // Pausing freezes the clock.
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.clock.runFor(120_000);
  await page.getByRole('button', { name: /Keep going/ }).click();
  await expect(page.locator('.left-count')).toHaveText('😠1');

  // Serve everyone else quickly.
  for (let round = 0; round < 20; round++) {
    if (await page.locator('.results').count()) break;
    await page.clock.runFor(3_000); // let the next customer walk up
    await tab(page, 'counter');
    await greetAll(page);
    await tab(page, 'blender');
    for (const id of await openTicketIds(page)) await blendTicket(page, id);
    await page.clock.runFor(1_600);
    await tab(page, 'counter');
    for (const d of await page.locator('[data-drink]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.for!))) {
      await page.locator(`[data-drink][data-for="${d}"]`).click();
      await page.click(`.customer[data-order="${d}"] .customer-btn`);
    }
    await page.clock.runFor(500);
  }

  await expect(page.getByRole('heading', { name: 'Day 1 done!' })).toBeVisible();
  const left = Number(await page.locator('[data-test="left"]').innerText());
  const served = Number(await page.locator('[data-test="served"]').innerText());
  expect(left).toBeGreaterThanOrEqual(1);
  expect(served + left).toBe(8);
  expect(served).toBeGreaterThanOrEqual(6);
  const profit = Number((await page.locator('[data-test="profit"]').innerText()).trim());
  expect(profit).toBeGreaterThan(40);
  await expect(page.locator('.review-list li').first()).toBeVisible();

  // The day reached the leaderboard once, with the shop's word-number name.
  await expect(page.locator('[data-test="rank"]')).toContainText('#1 for cash flow');
  await page.screenshot({ path: 'e2e/screenshots/shop-results-phone.png' });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ p_name: [0, 0, 0], p_served: served, p_left: left, p_profit: profit });
  expect((sent[0].p_stars as number[]).filter((s) => s === 1)).toHaveLength(left);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('capycafe.save')!).shop);
  expect(stored).toMatchObject({ days: 1, served, left, pending: [] });
  expect(stored.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(await walletCoins(page)).toBeGreaterThan(35);

  // Top Smoothie Shops shows the shop.
  await page.getByRole('button', { name: '🏆 Top Shops' }).click();
  await expect(page.getByRole('heading', { name: 'Top Smoothie Shops' })).toBeVisible();
  await expect(page.locator('.board-row.me')).toContainText('Sunny Mango Café');
  await page.getByRole('tab', { name: /Cash flow/ }).click();
  await expect(page.locator('.board-me')).toContainText('#1 for cash flow');
  await page.screenshot({ path: 'e2e/screenshots/shop-board-phone.png' });

  // Next day: supplies carried over, day 2.
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Play Solo' }).click();
  await expect(page.getByRole('button', { name: /Run the Shop/ })).toContainText('Day 2');
  expect(errors).toEqual([]);
});

test('a new shop is named from safe word lists first', async ({ page }) => {
  await seed(page, save({ shop: undefined }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play Solo' }).click();
  await page.getByRole('button', { name: /Run the Shop/ }).click();
  await expect(page.getByRole('heading', { name: 'Name your shop' })).toBeVisible();
  await page.getByRole('radio', { name: 'Breezy' }).click();
  await page.getByRole('radio', { name: 'Lagoon' }).click();
  await page.getByRole('radio', { name: 'Shack' }).click();
  await page.getByRole('button', { name: 'Open Breezy Lagoon Shack' }).click();
  await expect(page.locator('.sign-name')).toHaveText('Breezy Lagoon Shack');
  // Upgraded from version 1 style data with no shop: starts with one crate of each.
  await expect(page.locator('.supply').first()).toContainText('5 left');
});

test('co-op Run the Shop: the host picks the mode and both screens show impatient customers', async ({ browser }) => {
  const make = async (seedSave: object) => {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:4173', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    await ctx.route('**/rest/v1/rpc/**', (r) => r.fulfill({ json: board(true) }));
    const page = await ctx.newPage();
    await seed(page, seedSave);
    return { ctx, page };
  };
  const A = await make(save());
  const B = await make(save({ shop: undefined }));
  await A.page.goto(ONLINE_URL);
  await A.page.getByRole('button', { name: 'Play With Friends' }).click();
  await A.page.getByRole('button', { name: 'Create a Café Room' }).click();
  const code = (await A.page.locator('.code').getAttribute('aria-label'))!.replace('Room code', '').replace(/\s/g, '');
  await B.page.goto(ONLINE_URL);
  await B.page.getByRole('button', { name: 'Play With Friends' }).click();
  await B.page.locator('.code-input').fill(code);
  await B.page.getByRole('button', { name: 'Join' }).click();
  await A.page.getByRole('radio', { name: /Run the Shop/ }).click();
  await expect(B.page.locator('.mode-note')).toContainText('Run the Shop');
  await A.page.getByRole('button', { name: /Start shift/ }).click();
  await expect(B.page.locator('.pat-ring')).toHaveCount(1);
  await expect(A.page.locator('.pat-ring')).toHaveCount(1);
  await greetAll(B.page);
  const id = (await openTicketIds(A.page))[0];
  await blendTicket(A.page, id);
  await expect(A.page.locator('.ing .stock').first()).toBeVisible();
  const drink = B.page.locator(`[data-drink][data-for="${id}"]`);
  await expect(drink).not.toHaveClass(/blending/, { timeout: 4000 });
  await drink.click();
  await B.page.click(`.customer[data-order="${id}"] .customer-btn`);
  await expect(B.page.locator('.thanks-pop.review').first()).toContainText('★');
  await A.ctx.close();
  await B.ctx.close();
});
