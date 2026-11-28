import { expect, test } from '@playwright/test';

test('10,000 soldiers render in one draw call per unit type', async ({ page }) => {
  await page.goto('/?debug');
  const stage = page.locator('#stage');
  await expect(stage).toHaveAttribute('data-draw-calls', /^[1-9]\d*$/);
  await expect(page.getByTestId('debug-stats')).toContainText('10000 soldiers');
  // Terrain (4), cloud sea (1), scenery (up to 3) and one call per unit type (4): the default Theatre zoom draws L2 impostors.
  // The first frames can draw terrain only, until the worker's first snapshot arrives.
  // Scenery draws only the kinds that have placements in view (1 to 3), so the total is 10 to 12.
  await expect(stage).toHaveAttribute('data-draw-calls', /^(10|11|12)$/);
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
      return {
        writes: units.stats.snapshotWrites,
        versions: units.bufferVersions(),
        drawn: units.drawnCounts(),
      };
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

  // Exactly one snapshot: the write counter goes up by one and every type that draws
  // anything uploads its buffer exactly once (a type culled to nothing uploads nothing).
  await page.evaluate(() => window.hostfall?.step());
  const after = await read();
  expect(after.writes).toBe(before.writes + 1);
  expect(after.versions).toEqual(before.versions.map((v, t) => v + (after.drawn[t]! > 0 ? 1 : 0)));
});

test('soldier count follows the n parameter and is capped', async ({ page }) => {
  await page.goto('/?n=2500');
  await expect(page.getByTestId('debug-stats')).toContainText('2500 soldiers');
  await page.goto('/?n=999999');
  await expect(page.getByTestId('debug-stats')).toContainText('16300 soldiers');
});
