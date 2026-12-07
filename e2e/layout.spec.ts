// Layout smoke test: key controls stay on screen and nothing scrolls sideways.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startRelaxed } from './helpers';

const VIEWPORTS = {
  'iphone-se': { width: 375, height: 667 },
  'iphone-portrait': { width: 390, height: 844 },
  'iphone-landscape': { width: 844, height: 390 },
  'ipad-mini-portrait': { width: 744, height: 1133 },
  'ipad-mini-landscape': { width: 1133, height: 744 },
  desktop: { width: 1280, height: 800 },
};

async function inViewport(page: Page, loc: Locator, what: string) {
  const box = await loc.boundingBox();
  const vp = page.viewportSize()!;
  expect(box, `${what} rendered`).not.toBeNull();
  expect(box!.x, `${what} left edge`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${what} top edge`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${what} right edge`).toBeLessThanOrEqual(vp.width + 1);
  expect(box!.y + box!.height, `${what} bottom edge`).toBeLessThanOrEqual(vp.height + 1);
  expect(Math.min(box!.width, box!.height), `${what} touch size`).toBeGreaterThanOrEqual(40);
}

async function noSideScroll(page: Page, where: string) {
  const over = await page.evaluate(() => {
    const els = [document.scrollingElement!, ...document.querySelectorAll('.station-wrap, .decorate-body')];
    return els.some((e) => e.scrollWidth > e.clientWidth + 1);
  });
  expect(over, `${where} has horizontal overflow`).toBe(false);
}

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test(`layout: ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    for (const label of ['Play Solo', 'Play With Friends', 'Decorate Café']) {
      await inViewport(page, page.getByRole('button', { name: label }), label);
    }
    await noSideScroll(page, 'menu');
    await page.screenshot({ path: `e2e/screenshots/${name}-menu.png` });

    await startRelaxed(page);
    const customer = page.locator('.customer-btn').first();
    await inViewport(page, customer, 'first customer');
    await page.screenshot({ path: `e2e/screenshots/${name}-counter.png` });
    await customer.click();

    await page.locator('[data-action="tab"][data-station="blender"]').click();
    await inViewport(page, page.locator('.ticket.active'), 'active order ticket');
    await inViewport(page, page.locator('[data-action="blend"]'), 'Blend button');
    for (const ing of ['strawberry', 'ice']) await inViewport(page, page.locator(`[data-ing="${ing}"]`), `${ing} tile`);
    await inViewport(page, page.locator('[data-action="tab"][data-station="counter"]'), 'Counter tab');
    await page.locator('[data-ing="strawberry"]').click();
    await page.locator('[data-ing="ice"]').click();
    await page.locator('[data-action="blend"]').click(); // wrong on purpose: shows a hint
    await expect(page.locator('.coach.tone-oops')).toBeVisible();
    await inViewport(page, page.locator('[data-action="blend"]'), 'Blend button with hint showing');
    await noSideScroll(page, 'blender');
    await page.screenshot({ path: `e2e/screenshots/${name}-blender.png` });

    await page.goto('/');
    await page.getByRole('button', { name: 'Decorate Café' }).click();
    await inViewport(page, page.getByRole('button', { name: 'Back' }), 'Back button');
    await noSideScroll(page, 'decorate');
    await page.screenshot({ path: `e2e/screenshots/${name}-decorate.png` });
  });
}
