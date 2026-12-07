// Recorded sound effects, the beach loop and per-screen music are fetched after the first tap,
// and the music switch is remembered.
import { expect, test } from '@playwright/test';

test('loads the recordings after the first tap and picks music per screen', async ({ page }) => {
  const got = new Map<string, number>();
  page.on('response', (r) => {
    const m = r.url().match(/\/(sfx|music)\/([\w-]+)\.mp3$/);
    if (m) got.set(`${m[1]}/${m[2]}`, r.status());
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  expect([...got.keys()]).toEqual([]); // nothing downloads before a tap
  await page.getByRole('button', { name: 'Play Solo' }).click();

  // Every sound has at least one take, and the beach loop loads.
  await expect.poll(() => got.get('sfx/amb_beach'), { timeout: 15000 }).toBe(200);
  for (const name of ['tap-1', 'fruit_drop-1', 'ice_drop-1', 'blend-1', 'tip_coins-1', 'oops-1', 'bell-1', 'shift_complete-1', 'buy-1']) {
    expect(got.get(`sfx/${name}`), name).toBe(200);
  }
  // The shift plays the groove.
  await expect.poll(() => [200, 206].includes(got.get('music/shift') ?? 0)).toBe(true);

  // Decorate has its own song.
  await page.getByRole('button', { name: 'Leave shift' }).click();
  await page.getByRole('button', { name: 'Leave shift' }).last().click();
  await page.getByRole('button', { name: 'Decorate Café' }).click();
  await expect.poll(() => [200, 206].includes(got.get('music/decorate') ?? 0)).toBe(true);

  // Music off is saved and survives a reload; sound effects stay on.
  await page.getByRole('button', { name: /Music on/ }).click();
  await expect(page.getByRole('button', { name: /Music off/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /Music off/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sound effects on/ })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('capycafe.save')!).music)).toBe(false);
  got.clear();
  await page.getByRole('button', { name: 'Play Solo' }).click();
  await page.waitForTimeout(1500);
  expect(got.has('music/shift')).toBe(false); // no song downloads while music is off
  expect(errors).toEqual([]);
});
