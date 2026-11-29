import { expect, test } from '@playwright/test';

test('a new player goes from the bare URL through the menu into a battle', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  // Every control on the menu is finger sized.
  const small = await page.evaluate(
    () =>
      [...document.querySelectorAll('[data-testid="main-menu"] button')]
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.width < 43.5 || r.height < 43.5).length,
  );
  expect(small).toBe(0);
  await page.getByTestId('menu-level-easy').click();
  await page.getByTestId('menu-size-small').click();
  await page.getByTestId('menu-start').click();
  await page.waitForURL(/scenario=sandbox/);
  expect(page.url()).toContain('ai=easy');
  expect(page.url()).toContain('n=1000');
  await expect(page.getByTestId('main-menu')).toHaveCount(0);
  await expect(page.locator('canvas#game')).toBeVisible();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });
  test('the menu fits a phone without sideways scrolling', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('menu-start')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const box = await page.getByTestId('menu-start').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  });
});
