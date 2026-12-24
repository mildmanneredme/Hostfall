import { expect, test, type Page } from '@playwright/test';

interface Result {
  version: number;
  params: { scene: string; quality: string; soldiers: number; zoom: string; lod: number | null };
  environment: { pixelRatioUsed: number; devicePixelRatio: number };
  measured: {
    frames: number;
    drawCalls: { max: number };
    drawnSoldiers: { max: number };
    triangles: { max: number };
    lodFrames: number[];
    frameMs: { count: number; p99: number };
    sim: {
      snapshots: number;
      tickMs: { mean: number; max: number };
      writeMs: { max: number };
    } | null;
  };
}

declare global {
  interface Window {
    hostfallBench?: { status: string; result?: Result };
  }
}

async function runBench(page: Page, query: string): Promise<Result> {
  await page.goto(`/bench/?${query}`);
  await page.waitForFunction(() => window.hostfallBench?.status === 'done', undefined, {
    timeout: 90_000,
  });
  return page.evaluate(() => window.hostfallBench!.result!);
}

// Headless frame times are not trusted and are not gated (performance doc section 5): these
// tests check the render budget (counts) and that the report is well formed.
test.describe('/bench', () => {
  test('clash at 10,000 soldiers stays inside the render budget on Low', async ({ page }) => {
    const r = await runBench(page, 'scene=clash&soldiers=10000&quality=low&seconds=1&warmup=0.5');
    expect(r.version).toBe(1);
    expect(r.params).toMatchObject({ scene: 'clash', quality: 'low' });
    expect(r.params.soldiers).toBeGreaterThan(9_000);
    expect(r.measured.frames).toBeGreaterThan(0);
    // The camera frames the whole fight, so nearly every soldier is on screen.
    expect(r.measured.drawnSoldiers.max).toBeGreaterThan(8_000);
    expect(r.measured.drawCalls.max).toBeLessThanOrEqual(80); // mobile floor, doc 04 section 2
    expect(r.measured.triangles.max).toBeLessThanOrEqual(300_000);
  });

  test('clash at battle zoom draws real soldier geometry inside the budget', async ({ page }) => {
    // Framing the whole fight at 720p shrinks soldiers below the L2 threshold, so that run
    // draws L3 icons only. Battle zoom holds the contact line at L0 to L2 so the triangle
    // numbers include soldier meshes and impostors.
    const r = await runBench(
      page,
      'scene=clash&soldiers=10000&quality=low&zoom=battle&seconds=1&warmup=0.5',
    );
    expect(r.params.zoom).toBe('battle');
    expect(r.measured.lodFrames[3]).toBe(0);
    expect(r.measured.drawnSoldiers.max).toBeGreaterThan(0);
    expect(r.measured.drawCalls.max).toBeLessThanOrEqual(80);
    expect(r.measured.triangles.max).toBeLessThanOrEqual(300_000);
  });

  test('a phone-sized portrait viewport draws impostors at battle zoom', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 411, height: 813 } });
    const page = await context.newPage();
    const r = await runBench(
      page,
      'scene=clash&soldiers=5000&quality=medium&zoom=battle&seconds=1&warmup=0.5',
    );
    await context.close();
    // Was 100% L3 icons on a real phone before the L2 threshold dropped to 4 px.
    expect(r.measured.lodFrames[3]).toBe(0);
    expect(r.measured.lodFrames[2]).toBeGreaterThan(0);
  });

  test('lod=1 forces the reduced mesh for the whole run', async ({ page }) => {
    const r = await runBench(
      page,
      'scene=clash&soldiers=3000&quality=medium&zoom=battle&lod=1&seconds=1&warmup=0.5',
    );
    expect(r.params.lod).toBe(1);
    expect(r.measured.lodFrames[1]).toBe(r.measured.frames);
  });

  test('zooming out selects coarser levels of detail than zooming in', async ({ page }) => {
    // This used to run the timed pan sweep and count the levels a run happened to sample, which a
    // slow runner that drew few frames could not do. Two held zoom stops need one frame each,
    // however slow the runner is, and still fail if levels of detail stop following the zoom. The
    // sweep itself (Strategic to Close and back) is checked in src/bench/scenes.test.ts.
    const dominant = (frames: readonly number[]) => frames.indexOf(Math.max(...frames));
    const query = (zoom: string) =>
      `scene=clash&soldiers=3000&quality=medium&zoom=${zoom}&seconds=1&warmup=0.5&dpr=0.5`;
    const close = await runBench(page, query('close'));
    const far = await runBench(page, query('strategic'));
    expect(close.measured.frames).toBeGreaterThan(0);
    expect(far.measured.frames).toBeGreaterThan(0);
    expect(dominant(close.measured.lodFrames)).toBeLessThan(dominant(far.measured.lodFrames));
    expect(Math.max(close.measured.triangles.max, far.measured.triangles.max)).toBeLessThanOrEqual(
      600_000,
    );
  });

  for (const quality of ['low', 'medium', 'high']) {
    test(`the scene is visible on ${quality}, not just the haze colour`, async ({ page }) => {
      // Medium and High draw through the post pass; a pass that clears the frame leaves one flat
      // colour, which compresses to a few KB. A drawn battle is far bigger.
      await page.goto(
        `/bench/?scene=vista&soldiers=2000&quality=${quality}&zoom=battle&time=5&dpr=0.5&seconds=60&warmup=0`,
      );
      await page.waitForFunction(() => window.hostfallBench?.status === 'running', undefined, {
        timeout: 60_000,
      });
      await page.addStyleTag({ content: '.bench-panel{display:none!important}' });
      await page.waitForTimeout(1500);
      const png = await page.screenshot();
      expect(png.length).toBeGreaterThan(40_000);
    });
  }

  for (const zoom of ['battle', 'fit']) {
    test(`Medium clash at ${zoom} zoom stays under 600k triangles including the shadow pass`, async ({
      page,
    }) => {
      const r = await runBench(
        page,
        `scene=clash&soldiers=10000&quality=medium&zoom=${zoom}&seconds=2&warmup=0.5&dpr=0.5`,
      );
      expect(r.measured.triangles.max).toBeLessThanOrEqual(600_000);
    });
  }

  test('march runs and reports frame statistics', async ({ page }) => {
    const r = await runBench(page, 'scene=march&soldiers=3000&quality=low&seconds=4&warmup=1');
    expect(r.measured.frameMs.count).toBe(r.measured.frames);
    expect(r.measured.frameMs.p99).toBeGreaterThan(0);
    // march runs on the worker sim and reports its own timings.
    expect(r.measured.sim?.snapshots).toBeGreaterThan(0);
    expect(r.measured.sim?.tickMs.max).toBeGreaterThan(0);
    // The map is 768 m, so the default view shows only part of the army.
    expect(r.measured.drawnSoldiers.max).toBeGreaterThan(100);
    expect(r.measured.drawnSoldiers.max).toBeLessThanOrEqual(3000);
  });

  test('the quality preset caps the pixel ratio', async ({ browser }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    const low = await runBench(page, 'scene=march&soldiers=500&quality=low&seconds=0.5&warmup=0');
    expect(low.environment.devicePixelRatio).toBe(2);
    expect(low.environment.pixelRatioUsed).toBe(1);
    const high = await runBench(page, 'scene=march&soldiers=500&quality=high&seconds=0.5&warmup=0');
    expect(high.environment.pixelRatioUsed).toBe(2);
    const capped = await runBench(
      page,
      'scene=march&soldiers=500&quality=high&dpr=1.25&seconds=0.5&warmup=0',
    );
    expect(capped.environment.pixelRatioUsed).toBe(1.25);
    await context.close();
  });

  test('the results show on screen and download as JSON', async ({ page }) => {
    const r = await runBench(page, 'scene=march&soldiers=500&seconds=0.5&warmup=0');
    await expect(page.getByTestId('bench-table')).toContainText('draw calls');
    const download = page.waitForEvent('download');
    await page.getByTestId('bench-download').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^hostfall-bench-march-medium-.*\.json$/);
    const path = await file.path();
    const { readFileSync } = await import('node:fs');
    const saved = JSON.parse(readFileSync(path, 'utf8')) as Result;
    expect(saved.measured.frames).toBe(r.measured.frames);
    expect(saved.params.scene).toBe('march');
  });

  test('/bench without a trailing slash reaches the bench page', async ({ page }) => {
    await page.goto('/bench?scene=march&soldiers=500&seconds=0.5&warmup=0&autostart=0');
    await expect(page).toHaveURL(/\/bench\/\?scene=march/);
    await expect(page.getByTestId('bench-status')).toHaveText('ready');
  });

  test('autostart=0 waits for the Start button', async ({ page }) => {
    await page.goto('/bench/?scene=march&soldiers=500&seconds=0.5&warmup=0&autostart=0');
    await expect(page.getByTestId('bench-status')).toHaveText('ready');
    expect(await page.evaluate(() => window.hostfallBench?.status)).toBe('idle');
    await page.getByTestId('bench-start').click();
    await expect(page.getByTestId('bench-status')).toHaveText('done', { timeout: 60_000 });
  });
});
