import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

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

test('the precache list holds no unit-lab model or texture', async ({ request }) => {
  // Models and textures imported from src/devtools are built into assets/lab/ and must never
  // reach every player's cache; a real build is the only place this can be checked.
  const sw = await (await request.get('/sw.js')).text();
  const list = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)?.[1] ?? '[]') as string[];
  expect(list.some((f) => f.startsWith('./assets/'))).toBe(true);
  expect(list.filter((f) => f.startsWith('./assets/lab/'))).toEqual([]);
  // The lab folder exists and holds the models, so the filter above is not passing on nothing.
  const lab = readdirSync(resolve(import.meta.dirname, '../dist/assets/lab'));
  expect(lab.some((f) => f.endsWith('.glb'))).toBe(true);
  for (const f of lab) expect(list).not.toContain(`./assets/lab/${f}`);
});
