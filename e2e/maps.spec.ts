import { expect, test } from '@playwright/test';

for (const id of ['open-field', 'choke-points']) {
  test(`map ${id} loads and renders with its feature mask`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/?debug&map=${id}&n=500`);
    const stage = page.locator('#stage');
    await expect(stage).toHaveAttribute('data-draw-calls', /^[1-9]\d*$/);
    await expect(page.getByTestId('debug-stats')).toContainText('500 soldiers');
    expect(errors).toEqual([]);
  });
}
