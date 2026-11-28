import { expect, test } from '@playwright/test';

test('10,000 soldiers render in one draw call per unit type, written once per snapshot', async ({
  page,
}) => {
  await page.goto('/?debug');
  const stage = page.locator('#stage');
  await expect(stage).toHaveAttribute('data-draw-calls', /^[1-9]\d*$/);

  const stats = page.getByTestId('debug-stats');
  await expect(stats).toContainText('10000 soldiers');

  // Terrain (4) plus one call per unit type (4).
  const calls = Number(await stage.getAttribute('data-draw-calls'));
  expect(calls).toBe(8);

  // Instance buffers are written once per 100 ms snapshot (10 per second), not per frame.
  const readWrites = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            hostfall: { stage: { units: { stats: { snapshotWrites: number } } } };
          }
        ).hostfall.stage.units.stats.snapshotWrites,
    );
  const t0 = await page.evaluate(() => performance.now());
  const w0 = await readWrites();
  await page.waitForTimeout(2000);
  const w1 = await readWrites();
  const t1 = await page.evaluate(() => performance.now());
  const rate = ((w1 - w0) * 1000) / (t1 - t0);
  expect(rate).toBeGreaterThan(7);
  expect(rate).toBeLessThan(11);

  const text = await page.getByTestId('debug-writes').textContent();
  expect(text).toMatch(/instance writes \(\d+\.\d\/s\)/);
});

test('soldier count follows the n parameter and is capped', async ({ page }) => {
  await page.goto('/?n=2500');
  await expect(page.getByTestId('debug-stats')).toContainText('2500 soldiers');
  await page.goto('/?n=999999');
  await expect(page.getByTestId('debug-stats')).toContainText('16300 soldiers');
});
