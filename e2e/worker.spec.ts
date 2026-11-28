import { expect, test, type Page } from '@playwright/test';

// The sim runs in a worker (M2-T4). These tests check that the main thread keeps drawing
// whatever the worker does, and that pause and speed reach the sim.

const frames = (page: Page, n: number) =>
  page.evaluate(
    (count) =>
      new Promise<number>((resolve) => {
        const start = performance.now();
        let f = 0;
        const tick = () =>
          ++f >= count ? resolve(performance.now() - start) : requestAnimationFrame(tick);
        requestAnimationFrame(tick);
      }),
    n,
  );

test('worker sim ticks and the overlay shows its timings', async ({ page }) => {
  await page.goto('/?debug&n=2000&quality=low');
  await expect(page.getByTestId('debug-sim')).toContainText(/tick [1-9]\d* /);
  await expect(page.getByTestId('debug-sim')).toContainText('x1');
});

test('main thread keeps drawing while the worker is artificially slow', async ({ page }) => {
  // Reference: how long 30 frames take on this machine with a healthy worker.
  await page.goto('/?debug&n=2000&quality=low');
  await expect(page.getByTestId('debug-stats')).toContainText('2000 soldiers');
  const baseline = await frames(page, 30);
  // 400 ms per tick is four times the tick budget: the sim crawls, the page must not. The
  // limit is relative because shared CI runners draw with software GL on two cores.
  await page.goto('/?debug&n=2000&quality=low&slowSim=400');
  await expect(page.getByTestId('debug-stats')).toContainText('2000 soldiers');
  const ms = await frames(page, 30);
  expect(ms).toBeLessThan(baseline * 2.5 + 1000);
  const t0 = await page.evaluate(() => window.hostfall!.bridge.latest()?.tick ?? 0);
  await page.waitForTimeout(1500);
  const t1 = await page.evaluate(() => window.hostfall!.bridge.latest()?.tick ?? 0);
  // The sim is slow but alive: far fewer than the 15 ticks real time would give.
  expect(t1).toBeGreaterThanOrEqual(t0);
  expect(t1 - t0).toBeLessThan(10);
});

test('pause stops ticks and speed multiplies them', async ({ page }) => {
  await page.goto('/?debug&n=1000&quality=low');
  await expect(page.getByTestId('debug-sim')).toContainText(/tick [1-9]\d* /);
  const tick = () => page.evaluate(() => window.hostfall!.bridge.latest()?.tick ?? 0);
  await page.evaluate(() => window.hostfall!.bridge.setPaused(true));
  await page.waitForTimeout(400);
  const paused = await tick();
  await page.waitForTimeout(800);
  expect(await tick()).toBe(paused);
  await page.evaluate(() => {
    window.hostfall!.bridge.setPaused(false);
    window.hostfall!.bridge.setSpeed(4);
  });
  const before = await tick();
  await page.waitForTimeout(1000);
  // x4 is about 40 ticks a second; a loaded runner may run a little behind, so be modest.
  expect((await tick()) - before).toBeGreaterThan(15);
});
