import { expect, test } from '@playwright/test';

test('terrain renders in 4 chunk draws plus one for the cloud sea', async ({ page }) => {
  // No soldiers, so the count is terrain only.
  await page.goto('/?debug&n=0');
  const stage = page.locator('#stage');
  await expect(stage).toHaveAttribute('data-draw-calls', /^[1-9]\d*$/);
  const calls = Number(await stage.getAttribute('data-draw-calls'));
  const triangles = Number(await stage.getAttribute('data-triangles'));
  // 2 x 2 chunks (walls included), plus the cloud sea; water would be a sixth, none on this map.
  expect(calls).toBeLessThanOrEqual(8); // 4 chunks, cloud sea, up to 3 scenery kinds
  expect(triangles).toBeGreaterThan(10_000);
});

test('camera clamps pan and zoom', async ({ page }) => {
  await page.goto('/?debug');
  await page.waitForFunction(() => window.hostfall !== undefined);
  const result = await page.evaluate(() => {
    const cam = window.hostfall!.camera;
    cam.setWidth(1);
    const closest = cam.width;
    cam.setWidth(1e9);
    const widest = { width: cam.width, max: cam.maxViewWidth() };
    cam.setWidth(80);
    cam.panTo(-1e6, 1e6);
    return { closest, widest, x: cam.centreX, z: cam.centreZ };
  });
  expect(result.closest).toBe(25);
  expect(result.widest.width).toBeCloseTo(result.widest.max, 6);
  expect(result.x).toBeCloseTo(40 - 8, 6);
  expect(result.z).toBeGreaterThan(192);
  expect(result.z).toBeLessThan(768 + 8);
});
