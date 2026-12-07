import { expect, type Page } from '@playwright/test';

export const ROOM_SERVER = 'ws://localhost:8788';
export const ONLINE_URL = `/?server=${encodeURIComponent(ROOM_SERVER)}`;

export async function tab(page: Page, station: 'blender' | 'counter') {
  const t = page.locator(`[data-action="tab"][data-station="${station}"]`);
  if (await t.count()) await t.click();
}

/** Greet every customer who is waiting to be greeted. Returns how many were greeted. */
export async function greetAll(page: Page): Promise<number> {
  let n = 0;
  for (;;) {
    const btn = page.locator('.customer-btn[aria-label^="Greet"]').first();
    if (!(await btn.count())) return n;
    await btn.click();
    n++;
    await page.waitForTimeout(100);
  }
}

/** Make the drink for one ticket. Optionally fumble the recipe first. */
export async function blendTicket(page: Page, orderId: string, opts: { fumble?: boolean } = {}) {
  const ticket = page.locator(`[data-action="ticket"][data-order="${orderId}"]`);
  await ticket.click();
  await expect(ticket).toHaveAttribute('aria-pressed', 'true');
  const ings = (await ticket.getAttribute('data-ings'))!.split(',');
  if (await page.locator('[data-action="clear"]:not([disabled])').count()) await page.click('[data-action="clear"]');
  if (opts.fumble) {
    const wrong = ['strawberry', 'mango', 'banana', 'pineapple', 'coconut', 'ice'].find((i) => !ings.includes(i))!;
    await page.click(`[data-ing="${wrong}"]`);
    await page.click(`[data-ing="${ings[0]}"]`);
    await page.click('[data-action="blend"]');
    await expect(page.locator('.coach.tone-oops')).toContainText('Almost!');
    await expect(ticket).toBeVisible(); // order not lost
    await page.click(`[data-ing="${wrong}"]`); // take it back out
    for (const i of ings.slice(1)) await page.click(`[data-ing="${i}"]`);
  } else {
    for (const i of ings) await page.click(`[data-ing="${i}"]`);
  }
  await page.click('[data-action="blend"]');
  await expect(page.locator(`[data-drink][data-for="${orderId}"]`).or(page.locator(`[data-action="ticket"][data-order="${orderId}"].done`))).toHaveCount(1);
}

export async function openTicketIds(page: Page): Promise<string[]> {
  return page.locator('[data-action="ticket"]:not([disabled])').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.order!));
}

export async function serveDrink(page: Page, drinkFor: string) {
  const drink = page.locator(`[data-drink][data-for="${drinkFor}"]`);
  await expect(drink).not.toHaveClass(/blending/, { timeout: 4000 });
  await drink.click();
  await page.click(`.customer[data-order="${drinkFor}"] .customer-btn`);
  await expect(drink).toHaveCount(0);
}

export async function walletCoins(page: Page): Promise<number> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('capycafe.save') ?? '{"coins":0}').coins as number);
}

/** Play Solo → Relaxed Shift (the original no-timer shift). */
export async function startRelaxed(page: Page, how: 'click' | 'tap' = 'click') {
  await page.getByRole('button', { name: 'Play Solo' })[how]();
  await page.getByRole('button', { name: /Relaxed Shift/ })[how]();
}
