import { expect, test } from '@playwright/test';

test('10,000 soldiers render in one draw call per unit type', async ({ page }) => {
  await page.goto('/?debug');
  const stage = page.locator('#stage');
  await expect(stage).toHaveAttribute('data-draw-calls', /^[1-9]\d*$/);
  await expect(page.getByTestId('debug-stats')).toContainText('10000 soldiers');
  // Terrain (4) plus one call per unit type (4).
  expect(Number(await stage.getAttribute('data-draw-calls'))).toBe(8);
  await expect(page.getByTestId('debug-writes')).toContainText(/instance writes \(\d+\.\d\/s\)/);
});

test('instance buffers change only when a snapshot is applied, never per frame', async ({
  page,
}) => {
  await page.goto('/?debug');
  await expect(page.getByTestId('debug-stats')).toContainText('10000 soldiers');
  await page.evaluate(() => window.hostfall?.pause());

  const read = () =>
    page.evaluate(() => {
      const units = window.hostfall!.stage.units;
      return { writes: units.stats.snapshotWrites, versions: units.bufferVersions() };
    });

  const before = await read();

  // Let the renderer draw many frames with no snapshot: nothing may be written. Frame
  // count, not elapsed time, so a slow software-GL runner cannot change the outcome.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let frames = 0;
        const tick = () => (++frames >= 12 ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
  );
  expect(await read()).toEqual(before);

  // Exactly one snapshot: the write counter goes up by one and every type's buffer
  // uploads exactly once.
  await page.evaluate(() => window.hostfall?.step());
  const after = await read();
  expect(after.writes).toBe(before.writes + 1);
  expect(after.versions).toEqual(before.versions.map((v) => v + 1));
});

test('soldier count follows the n parameter and is capped', async ({ page }) => {
  await page.goto('/?n=2500');
  await expect(page.getByTestId('debug-stats')).toContainText('2500 soldiers');
  await page.goto('/?n=999999');
  await expect(page.getByTestId('debug-stats')).toContainText('16300 soldiers');
});
