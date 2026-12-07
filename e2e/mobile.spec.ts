// Touch play on emulated phones and tablets (Chromium with the device's size, pixel ratio and touch).
import { devices, expect, test, type Page } from '@playwright/test';
import { startRelaxed } from './helpers';

function device(name: string) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType, ...rest } = devices[name];
  return rest;
}

async function guidedOrderByTouch(page: Page) {
  await startRelaxed(page, 'tap');
  await page.locator('.customer-btn').first().tap();
  await page.locator('[data-action="tab"][data-station="blender"]').tap();
  await page.locator('[data-ing="strawberry"]').tap();
  await page.locator('[data-ing="mango"]').tap();
  await page.locator('[data-action="blend"]').tap();
  await page.locator('[data-action="tab"][data-station="counter"]').tap();
  const drink = page.locator('[data-drink]');
  await expect(drink).not.toHaveClass(/blending/, { timeout: 4000 });
  await drink.tap();
  await page.locator('.customer-btn').first().tap();
  await expect(page.locator('.hud-orders b')).toHaveText('1/6');
}

for (const [name, opts] of [
  ['iPhone 13', {}],
  ['iPhone SE', {}],
  ['iPad Mini landscape', {}],
  ['Pixel 7', {}],
] as const) {
  test.describe(name, () => {
    test.use({ ...device(name), ...opts });

    test(`plays the guided order by touch on ${name}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const art: Record<string, number> = {};
      page.on('response', (r) => {
        const m = r.url().match(/(staff-(capy|partner)|avatar-(capy|partner))\.webp$/);
        if (m) art[m[1]] = r.status();
      });
      await page.goto('/');
      await guidedOrderByTouch(page);
      // The Capy Kart capys are drawn behind the counter and in the station tabs.
      expect(art['staff-capy']).toBe(200);
      expect(art['staff-partner']).toBe(200);
      expect(art['avatar-capy']).toBe(200);
      await expect(page.locator('.scene-art image.staff-capy')).toBeAttached();
      // The page never scrolls sideways or zooms.
      const metrics = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        touchAction: getComputedStyle(document.documentElement).touchAction,
        locked: document.documentElement.classList.contains('locked'),
      }));
      expect(metrics).toEqual({ overflow: false, touchAction: 'manipulation', locked: true });
      await page.screenshot({ path: `e2e/screenshots/touch-${name.replace(/\s+/g, '-').toLowerCase()}.png` });
      expect(errors).toEqual([]);
    });
  });
}

test('installable: manifest and home-screen icons are served', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(new URL(href!, page.url()).href)).json();
  expect(manifest).toMatchObject({ name: 'Capy Café', display: 'standalone', start_url: './' });
  for (const icon of manifest.icons) {
    const res = await request.get(new URL(icon.src, new URL(href!, page.url())).href);
    expect(res.status(), icon.src).toBe(200);
  }
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect((await request.get(new URL(apple!, page.url()).href)).status()).toBe(200);
});
