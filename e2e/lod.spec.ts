import { expect, test, type Page } from '@playwright/test';
import { extraCalls } from './drawCalls';

/** Waits for `frames` rendered frames: frame count, not time, so slow software GL cannot flake. */
function frames(page: Page, count: number): Promise<void> {
  return page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let seen = 0;
        const tick = () => (++seen >= n ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    count,
  );
}

async function zoomTo(page: Page, width: number): Promise<void> {
  await page.evaluate((w) => {
    const camera = window.hostfall!.camera;
    camera.setWidth(w);
    camera.panTo(192, 192);
  }, width);
  await frames(page, 6);
}

const read = (page: Page) =>
  page.evaluate(() => {
    const stage = window.hostfall!.stage;
    return { ...stage.units.stats, ...stage.stats() };
  });

test.describe('level of detail and culling', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?debug');
    await expect(page.getByTestId('debug-stats')).toContainText('10000 soldiers');
    await page.evaluate(() => window.hostfall?.pause());
  });

  test('Battle zoom with 10,000 soldiers is within the Low triangle budget on L2 impostors', async ({
    page,
  }) => {
    await zoomTo(page, 80);
    const stats = await read(page);
    expect(stats.lod).toBe(2);
    expect(stats.triangles).toBeLessThan(300_000);
    // Terrain 4, cloud sea 1, up to 4 unit types; scenery and grounding meshes are subtracted.
    expect(stats.calls - (await extraCalls(page))).toBeLessThanOrEqual(9);
  });

  test('Strategic zoom draws squad icons instead of soldiers', async ({ page }) => {
    await zoomTo(page, 9999);
    const stats = await read(page);
    expect(stats.lod).toBe(3);
    // Terrain (4), the cloud sea and one instanced icon draw.
    expect(stats.calls - (await extraCalls(page))).toBe(6); // terrain 4, cloud sea 1, icons 1
  });

  test('Close zoom uses real meshes (L0 or L1) and culls squads that are off screen', async ({
    page,
  }) => {
    await zoomTo(page, 25);
    const stats = await read(page);
    // 1,280 px across 25 m puts a soldier over 48 px, so L0; narrower screens fall to L1.
    expect(stats.lod).toBeLessThanOrEqual(1);
    expect(stats.culledSquads).toBeGreaterThan(0);
    expect(stats.drawn).toBeLessThan(stats.soldiers / 4);
    expect(stats.triangles).toBeLessThan(300_000);
  });

  test('panning past the padded rectangle re-culls without a snapshot', async ({ page }) => {
    await zoomTo(page, 25);
    const before = await page.evaluate(() => ({
      writes: window.hostfall!.stage.units.stats.snapshotWrites,
      versions: window.hostfall!.stage.units.bufferVersions(),
    }));
    await page.evaluate(() => window.hostfall!.camera.panTo(60, 60));
    await frames(page, 4);
    const after = await page.evaluate(() => ({
      writes: window.hostfall!.stage.units.stats.snapshotWrites,
      versions: window.hostfall!.stage.units.bufferVersions(),
      drawn: window.hostfall!.stage.units.stats.drawn,
    }));
    expect(after.writes).toBe(before.writes);
    expect(after.versions).not.toEqual(before.versions);
    expect(after.drawn).toBeGreaterThan(0);
  });
});
