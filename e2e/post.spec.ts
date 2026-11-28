import { expect, test } from '@playwright/test';

// Pass counts per preset (art doc 1.7): Low has no post pass, Medium one combined pass plus
// the bloom downsample, High the full chain (GTAO, bloom, grade, SMAA) loaded on demand.
const EXPECTED: Record<string, (passes: number) => boolean> = {
  low: (passes) => passes === 0,
  medium: (passes) => passes === 2,
  high: (passes) => passes >= 8,
};

for (const quality of ['low', 'medium', 'high'] as const) {
  test(`${quality}: post pass count`, async ({ page }) => {
    await page.goto(`/?debug&n=50&quality=${quality}`);
    await page.waitForFunction(() => window.hostfall !== undefined);
    await page.evaluate(() => window.hostfall!.stage.postReady());
    // Let a frame draw through the final path before counting.
    await page.waitForTimeout(2000);
    const passes = await page.evaluate(() => window.hostfall!.stage.postPasses());
    expect(EXPECTED[quality]!(passes), `${quality} drew ${passes} passes`).toBe(true);
  });
}

test('High chain is a separate chunk that Low and Medium never request', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  await page.goto('/?debug&n=0&quality=medium');
  await page.waitForFunction(() => window.hostfall !== undefined);
  await page.waitForTimeout(1000);
  expect(requested.some((u) => /highChain/.test(u))).toBe(false);
  await page.goto('/?debug&n=0&quality=high');
  await page.waitForFunction(() => window.hostfall !== undefined);
  await page.evaluate(() => window.hostfall!.stage.postReady());
  expect(requested.some((u) => /highChain/.test(u))).toBe(true);
});

test("High: GTAO samples the scene's depth on every frame (buffer swaps stay even)", async ({
  page,
}) => {
  await page.goto('/?debug&n=50&quality=high');
  await page.waitForFunction(() => window.hostfall !== undefined);
  await page.evaluate(() => window.hostfall!.stage.postReady());
  // Several frames through the final chain.
  await page.waitForFunction(() => window.hostfall!.stage.postPasses() >= 8);
  await page.waitForTimeout(3000);
  const mismatched = await page.evaluate(() => window.hostfall!.stage.postMismatchedFrames());
  expect(mismatched).toBe(0);
});
