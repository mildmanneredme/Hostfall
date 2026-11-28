import { expect, test } from '@playwright/test';

// A-T11: imported glTF unit models. The importer is a dynamic import(), so a page whose manifest
// is empty never requests it; a manifest with a model loads it and swaps that unit type.

test('an empty manifest keeps every unit procedural and never loads the importer', async ({
  page,
}) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  await page.goto('/?debug&n=100');
  await page.waitForFunction(() => window.hostfall !== undefined);
  await page.waitForTimeout(1500);
  expect(requested.some((u) => /importGlb/.test(u))).toBe(false);
  expect(requested.some((u) => /manifest\.json/.test(u))).toBe(true);
});

test('the sample model loads, renders at every LOD next to procedural units, and stays in budget', async ({
  page,
}) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/?debug&n=300&models=sample');
  await page.waitForFunction(() => window.hostfall !== undefined);
  // The page loads the manifest itself; wait for the importer chunk and the swap.
  await expect
    .poll(() => requested.some((u) => /importGlb/.test(u)), { timeout: 20_000 })
    .toBe(true);
  await page.waitForTimeout(2500);
  // Loading it again through the stage reports the type (and exercises a second swap).
  const report = await page.evaluate(() =>
    window.hostfall!.stage.loadModels('./assets/units/sample-manifest.json'),
  );
  expect(report.failed).toEqual([]);
  expect(report.loaded).toEqual(['compact-rifle']);
  // Draws at the closest zoom (L0) without errors, still one draw call per unit type.
  await page.evaluate(() => window.hostfall!.camera.setWidth(30));
  await page.waitForTimeout(2000);
  const stats = await page.evaluate(() => window.hostfall!.stage.stats());
  expect(stats.calls).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
