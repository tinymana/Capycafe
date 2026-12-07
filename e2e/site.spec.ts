// The website: sections render, every image and link works, and "Play here" opens the game.
import { expect, test } from '@playwright/test';

const SITE = 'http://localhost:4174/';

test('website renders, links to the game and plays it in a frame', async ({ page }) => {
  const bad: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
  });
  page.on('requestfailed', (r) => bad.push(`failed ${r.url()}`));
  page.on('pageerror', (e) => bad.push(e.message));
  await page.goto(SITE);
  await expect(page.getByRole('heading', { name: 'Your own smoothie stand' })).toBeVisible();
  await expect(page.locator('.recipe')).toHaveCount(6);
  await expect(page.locator('.note')).toHaveCount(3);
  await expect(page.locator('#latest-version a')).toContainText('v0.3.0');
  await expect(page.locator('.foot img')).toHaveAttribute('alt', 'Tiny Mana Studios');

  // Load every image on the page (lazy ones too) and check none are broken.
  await page.evaluate(async () => {
    document.querySelectorAll<HTMLImageElement>('img[loading=lazy]').forEach((i) => (i.loading = 'eager'));
    await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => (i.onload = i.onerror = r)))));
  });
  const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src));
  expect(broken).toEqual([]);

  // Filter dev notes.
  await page.getByRole('button', { name: 'Fixed', exact: true }).click();
  await expect(page.locator('.note:not([hidden])')).toHaveCount(1);

  // "Play here" loads the game in a frame.
  await page.getByRole('button', { name: 'Play here' }).click();
  const game = page.frameLocator('.game-frame iframe');
  await expect(game.getByRole('button', { name: 'Play Solo' })).toBeVisible();

  // "Play now" goes to the game itself.
  await page.getByRole('link', { name: 'Play now' }).first().click();
  await expect(page).toHaveURL(/\/play\/$/);
  await expect(page.getByRole('button', { name: 'Play With Friends' })).toBeVisible();
  expect(bad).toEqual([]);
});
