import { expect, test } from '@playwright/test';

// The battle scenario on the real page: two armies on the worker's combat sim. Soldiers on both
// sides die, and the snapshot (what the renderer draws) shrinks with them.

test('battle scenario: armies meet and the soldier count falls', async ({ page }) => {
  await page.goto('/?debug&scenario=battle&n=2000');
  await page.waitForFunction(() => window.hostfall?.bridge.latest() != null, undefined, {
    timeout: 60_000,
  });
  await page.evaluate(() => window.hostfall!.bridge.setSpeed(4));
  const start = await page.evaluate(() => window.hostfall!.bridge.latest()!.soldiers);
  expect(start).toBeGreaterThan(1900);
  await expect
    .poll(() => page.evaluate(() => window.hostfall!.bridge.latest()!.soldiers), {
      timeout: 120_000,
    })
    .toBeLessThan(start - 100);
});

test('a small battle ends with a result banner and a play-again button', async ({ page }) => {
  await page.goto('/?debug&scenario=battle&n=120');
  await page.waitForFunction(() => window.hostfall?.bridge.latest() != null, undefined, {
    timeout: 60_000,
  });
  await page.evaluate(() => window.hostfall!.bridge.setSpeed(4));
  const banner = page.getByTestId('match-result');
  await expect(banner).toBeVisible({ timeout: 150_000 });
  await expect(page.getByTestId('match-result-title')).toHaveText(/Victory|Defeat|Draw/);
  const again = await page.getByTestId('match-again').boundingBox();
  expect(Math.min(again!.width, again!.height)).toBeGreaterThanOrEqual(44);
});
