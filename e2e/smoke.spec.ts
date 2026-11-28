import { expect, test } from '@playwright/test';

test('built app loads and has a canvas', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.locator('canvas#game')).toBeAttached();
  expect(errors).toEqual([]);
});
