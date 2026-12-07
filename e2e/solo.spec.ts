import { expect, test } from '@playwright/test';
import { blendTicket, greetAll, openTicketIds, serveDrink, startRelaxed, tab, walletCoins } from './helpers';

test('a complete solo shift with a bad recipe and a wrong customer, then a décor purchase that survives refresh', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await startRelaxed(page);

  // Guided first order: exactly one customer and a coach line.
  await expect(page.locator('.customer')).toHaveCount(1);
  await expect(page.locator('.coach.tone-guide')).toContainText('Say hi');

  let fumbled = false;
  let wrongCustomerTried = false;
  for (let round = 0; round < 12; round++) {
    if (await page.locator('.results').count()) break;
    await tab(page, 'counter');
    await greetAll(page);
    await tab(page, 'blender');
    for (const id of await openTicketIds(page)) {
      await blendTicket(page, id, { fumble: !fumbled });
      fumbled = true;
    }
    await tab(page, 'counter');
    const drinks = await page.locator('[data-drink]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.for!));
    if (!wrongCustomerTried && drinks.length > 0) {
      const others = await page.locator('.customer').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.order!));
      const wrong = others.find((o) => o !== drinks[0]);
      if (wrong) {
        const drink = page.locator(`[data-drink][data-for="${drinks[0]}"]`);
        await expect(drink).not.toHaveClass(/blending/, { timeout: 4000 });
        await drink.click();
        await page.click(`.customer[data-order="${wrong}"] .customer-btn`);
        await expect(page.locator('.coach.tone-oops')).toContainText('Oops!');
        await expect(drink).toHaveCount(1); // still there to serve correctly
        await drink.click(); // put it back down so serveDrink can pick it up
        wrongCustomerTried = true;
      }
    }
    for (const forOrder of drinks) {
      if (await page.locator('.results').count()) break;
      await serveDrink(page, forOrder);
    }
  }
  expect(fumbled).toBe(true);
  expect(wrongCustomerTried).toBe(true);

  await expect(page.getByRole('heading', { name: 'Shift complete!' })).toBeVisible();
  await expect(page.locator('[data-test="orders"]')).toHaveText('6/6');
  const tips = Number((await page.locator('[data-test="tips"]').innerText()).trim());
  expect(tips).toBeGreaterThanOrEqual(30);
  await expect(page.locator('[data-test="wallet"]')).toHaveText(String(tips));
  expect(await walletCoins(page)).toBe(tips);
  await page.screenshot({ path: 'e2e/screenshots/solo-results-phone.png' });

  // Spend tips on the cheapest item.
  await page.getByRole('button', { name: 'Decorate Café' }).click();
  await page.getByRole('button', { name: /Buy Coral Stools/ }).click();
  await expect(page.locator('.shop-note')).toContainText('Coral Stools unlocked');
  await expect(page.locator('.decorate-screen .wallet b')).toHaveText(String(tips - 15));
  await page.screenshot({ path: 'e2e/screenshots/decorate-phone.png' });

  // Refresh: purchase, equip and wallet all survive.
  await page.reload();
  await expect(page.locator('.menu .wallet b')).toHaveText(String(tips - 15));
  await page.getByRole('button', { name: 'Decorate Café' }).click();
  await expect(page.getByRole('button', { name: 'Put away Coral Stools' })).toBeVisible();
  // Re-equipping an owned item is free.
  await page.getByRole('button', { name: 'Put away Coral Stools' }).click();
  await page.getByRole('button', { name: 'Use Coral Stools' }).click();
  await expect(page.locator('.decorate-screen .wallet b')).toHaveText(String(tips - 15));

  // Second shift is not guided and shows two customers at once with the stools in the café.
  await page.getByRole('button', { name: 'Back' }).click();
  await startRelaxed(page);
  await expect(page.locator('.customer')).toHaveCount(2);
  await expect(page.locator('.coach.tone-guide')).toHaveCount(0);
  await expect(page.locator('.scene-art svg ellipse[fill="#ff6f61"]').first()).toBeAttached();
  expect(errors).toEqual([]);
});

test('online mode shows a clear status screen when no room server is configured', async ({ page }) => {
  await page.route('**/config.json', (r) => r.fulfill({ json: {} }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play With Friends' }).click();
  await expect(page.getByRole('heading', { name: 'Online rooms are not set up yet' })).toBeVisible();
  await expect(page.locator('.code-input')).toHaveCount(0); // no mock lobby
  await page.getByRole('button', { name: 'Play Solo instead' }).click();
  await expect(page.getByRole('button', { name: /Relaxed Shift/ })).toBeVisible();
});

test('keyboard can play the guided order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await startRelaxed(page);
  await page.keyboard.press('g'); // greet
  await page.keyboard.press('s'); // switch to blender
  await page.keyboard.press('1'); // strawberry
  await page.keyboard.press('2'); // mango
  await page.keyboard.press('b'); // blend
  await page.waitForTimeout(1600);
  await page.keyboard.press('s'); // back to counter
  await page.keyboard.press('d'); // pick up drink
  await page.keyboard.press('1'); // serve customer in the first spot
  await expect(page.locator('.hud-orders b')).toHaveText('1/6');
});
