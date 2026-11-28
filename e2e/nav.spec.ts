import { expect, test } from '@playwright/test';

test('the nav debug page runs the sim and draws it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/nav/?map=choke-points&scene=swarm&soldiers=1000');
  await expect(page.locator('#stats')).toContainText(/tick [1-9]\d* ·/, { timeout: 15_000 });
  await expect(page.locator('#bar button').first()).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#bar button', { hasText: 'clearance' }).click();
  await expect(page.locator('#bar button', { hasText: 'clearance' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(errors).toEqual([]);
});
