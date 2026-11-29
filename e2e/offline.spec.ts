import { expect, test } from '@playwright/test';

// The service worker is off under automation, so this spec starts Chromium without the automation
// flag. It is the only test that exercises the offline cache (M9-T3).
// `test.use` replaces the config's launchOptions, so the sandbox browser path is repeated here.
const executablePath = process.env['PW_CHROMIUM_PATH'];
test.use({
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
  },
});

test('after one visit the game launches with the network off', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  expect(await page.evaluate(() => navigator.webdriver)).toBe(false);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The page is controlled after the worker claims it; the precache finishes before that.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(page.locator('canvas#game')).toBeVisible();
});
