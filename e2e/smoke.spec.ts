import { expect, test } from '@playwright/test';

test('built app loads and has a canvas', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/?menu=off');
  await expect(page.locator('canvas#game')).toBeAttached();
  // The renderer is live: a WebGL2 context exists and the canvas has a real size.
  const live = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('canvas#game');
    return !!c && c.width > 0 && c.height > 0 && c.getContext('webgl2') !== null;
  });
  expect(live).toBe(true);
  expect(errors).toEqual([]);
});
