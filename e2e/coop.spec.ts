import { expect, test, type Browser, type Page } from '@playwright/test';
import { ONLINE_URL, blendTicket, greetAll, openTicketIds, walletCoins } from './helpers';

async function player(browser: Browser, viewport: { width: number; height: number }, seed?: object) {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:4173', reducedMotion: 'reduce', viewport, hasTouch: true });
  if (seed) {
    await ctx.addInitScript((save) => {
      if (!localStorage.getItem('capycafe.save')) localStorage.setItem('capycafe.save', JSON.stringify(save));
    }, seed);
  }
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}

const drinksFor = (page: Page) => page.locator('[data-drink]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.for!));

test('two-browser co-op shift: bad recipe, bell, wrong customer, reconnect, payout once, host décor', async ({ browser }) => {
  // Host owns rainbow stools; their café is shown to both players during the shift.
  const hostSave = {
    version: 1,
    coins: 0,
    owned: ['counter-turquoise', 'stools-rainbow'],
    equipped: { counter: 'counter-turquoise', stools: 'stools-rainbow' },
    claimedPayouts: [],
    tutorialDone: true,
    muted: true,
    stats: { shifts: 0, orders: 0, tipsEarned: 0 },
  };
  const A = await player(browser, { width: 390, height: 844 }, hostSave); // iPhone, host
  const B = await player(browser, { width: 744, height: 1133 }); // iPad mini, guest
  const a = A.page;
  const b = B.page;

  await a.goto(ONLINE_URL);
  await a.getByRole('button', { name: 'Play With Friends' }).click();
  await a.getByRole('button', { name: 'Create a Café Room' }).click();
  const codeLabel = await a.locator('.code').getAttribute('aria-label');
  const code = codeLabel!.replace('Room code', '').replace(/\s/g, '');
  expect(code).toMatch(/^[A-Z]{4}$/);
  await expect(a.getByRole('button', { name: 'Waiting for partner…' })).toBeDisabled();

  await b.goto(ONLINE_URL);
  await b.getByRole('button', { name: 'Play With Friends' }).click();
  await b.locator('.code-input').fill('ZZZZ' === code ? 'YYYY' : 'ZZZZ');
  await b.getByRole('button', { name: 'Join' }).click();
  await expect(b.locator('#join-msg')).toContainText('could not find');
  await b.locator('.code-input').fill(code.toLowerCase());
  await b.getByRole('button', { name: 'Join' }).click();
  await expect(b.getByText('Waiting for the host to start the shift…')).toBeVisible();
  await a.screenshot({ path: 'e2e/screenshots/coop-lobby-phone.png' });

  // Swap stations and back again.
  await a.getByRole('button', { name: '⇄ Swap stations' }).click();
  await expect(a.locator('.seat.mine')).toHaveAttribute('data-station', 'counter');
  await b.getByRole('button', { name: '⇄ Swap stations' }).click();
  await expect(a.locator('.seat.mine')).toHaveAttribute('data-station', 'blender');

  await a.getByRole('button', { name: /Start shift/ }).click();
  await expect(a.locator('.play')).toBeVisible();
  await expect(b.locator('.play')).toBeVisible();
  // Host décor appears on the guest's screen.
  await expect(b.locator('.scene-art svg ellipse[fill="#a66cff"]').first()).toBeAttached();
  await expect(a.locator('.tabs .tab')).toHaveCount(0); // each player sees only their station
  await expect(a.locator('.hud-me')).toContainText('Blender');
  await expect(b.locator('.hud-me')).toContainText('Counter');

  // Guest greets; host sees the ticket and rings the bell; guest sees the highlight.
  expect(await greetAll(b)).toBe(1);
  await expect(a.locator('[data-action="ticket"]')).toHaveCount(1);
  const first = (await openTicketIds(a))[0];
  await a.locator(`[data-action="bell"][data-order="${first}"]`).click();
  await expect(b.locator(`.customer[data-order="${first}"]`)).toHaveClass(/belled/);
  await expect(b.locator('.partner-bar')).toBeVisible();

  // Bad recipe on the host, then the right one.
  await blendTicket(a, first, { fumble: true });
  await expect(b.locator(`[data-drink][data-for="${first}"]`)).toHaveCount(1);
  await expect(b.locator('.partner-status')).toContainText(/Blending|Waiting for orders/);

  // Guest drops off (navigates away) — host's shift pauses.
  await b.goto('about:blank');
  await expect(a.locator('.overlay')).toContainText('Shift paused');
  await a.screenshot({ path: 'e2e/screenshots/coop-paused-phone.png' });
  // Guest comes back in the same tab and resumes from the server snapshot.
  await b.goto(ONLINE_URL);
  await expect(b.locator('.play')).toBeVisible();
  await expect(b.locator(`[data-drink][data-for="${first}"]`)).toHaveCount(1);
  await expect(a.locator('.overlay')).toHaveCount(0);

  // Serve the first drink, then run the rest of the shift.
  let wrongTried = false;
  for (let round = 0; round < 14; round++) {
    if (await b.locator('.results').count()) break;
    await greetAll(b);
    await a.waitForTimeout(250);
    for (const id of await openTicketIds(a)) await blendTicket(a, id);
    await b.waitForTimeout(250);
    for (const forOrder of await drinksFor(b)) {
      const drink = b.locator(`[data-drink][data-for="${forOrder}"]`);
      await expect(drink).not.toHaveClass(/blending/, { timeout: 4000 });
      const customers = await b.locator('.customer').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.order!));
      const wrong = customers.find((c) => c !== forOrder);
      if (!wrongTried && wrong) {
        await drink.click();
        await b.click(`.customer[data-order="${wrong}"] .customer-btn`);
        await expect(b.locator('.coach.tone-oops')).toContainText('Oops!');
        await expect(drink).toHaveCount(1);
        await b.screenshot({ path: 'e2e/screenshots/coop-wrong-customer-ipad.png' });
        wrongTried = true;
      } else {
        await drink.click();
      }
      await b.click(`.customer[data-order="${forOrder}"] .customer-btn`);
      await expect(drink).toHaveCount(0);
    }
  }
  expect(wrongTried).toBe(true);

  // Both see the same payout and both wallets get the full tips.
  await expect(a.locator('.results')).toBeVisible();
  await expect(b.locator('.results')).toBeVisible();
  await expect(a.locator('[data-test="orders"]')).toHaveText('6/6');
  const tips = Number((await a.locator('[data-test="tips"]').innerText()).trim());
  await expect(b.locator('[data-test="tips"]')).toHaveText(String(tips));
  expect(await walletCoins(a)).toBe(tips);
  expect(await walletCoins(b)).toBe(tips);
  await b.screenshot({ path: 'e2e/screenshots/coop-results-ipad.png' });

  // Reopening the results (reload → reconnect) must not pay again.
  await b.reload();
  await expect(b.locator('.results')).toBeVisible();
  await expect(b.locator('.wallet-line')).toContainText('already in your wallet');
  expect(await walletCoins(b)).toBe(tips);

  // Play again goes back to the room lobby for another shift.
  await a.getByRole('button', { name: 'Play Again' }).click();
  await expect(a.locator('.lobby')).toBeVisible();
  await expect(b.locator('.lobby')).toBeVisible();

  // Host leaves: guest is told the room closed.
  await a.getByRole('button', { name: 'Leave room' }).click();
  await expect(b.getByRole('heading', { name: 'Room closed' })).toBeVisible();

  expect(A.errors).toEqual([]);
  expect(B.errors).toEqual([]);
  await A.ctx.close();
  await B.ctx.close();
});

test('a resume token for a room that no longer exists returns to the menu with an explanation', async ({ browser }) => {
  const P = await player(browser, { width: 390, height: 844 });
  await P.page.goto('/');
  await P.page.evaluate(() =>
    sessionStorage.setItem('capycafe.room', JSON.stringify({ code: 'QQQQ', token: 'stale-token', seat: 1, url: 'ws://localhost:8788' })),
  );
  await P.page.reload();
  await expect(P.page.getByRole('heading', { name: 'Room closed' })).toBeVisible();
  await expect(P.page.getByText(/expired or the server restarted/)).toBeVisible();
  await P.page.getByRole('button', { name: 'Back to menu' }).click();
  await expect(P.page.locator('.menu')).toBeVisible();
  await P.ctx.close();
});
