import { expect, test, type Page } from '@playwright/test';

async function expectFilled(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const c = document.querySelector('canvas#game');
        if (!c) return null;
        const r = c.getBoundingClientRect();
        const root = document.documentElement;
        return {
          w: Math.round(r.width),
          h: Math.round(r.height),
          x: Math.round(r.left),
          y: Math.round(r.top),
          // The drawing buffer must match the displayed size in device pixels.
          bufferMatches:
            (c as HTMLCanvasElement).width === Math.floor(r.width * Math.min(devicePixelRatio, 2)),
          scrollbarX: root.scrollWidth > root.clientWidth,
          scrollbarY: root.scrollHeight > root.clientHeight,
        };
      }),
    )
    .toEqual({
      w: width,
      h: height,
      x: 0,
      y: 0,
      bufferMatches: true,
      scrollbarX: false,
      scrollbarY: false,
    });
}

test('canvas fills the viewport through resize and rotation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?menu=off');
  await expectFilled(page, 1280, 720);
  await expectFilled(page, 800, 600);
  // Phone landscape, then rotated to portrait.
  await expectFilled(page, 844, 390);
  await expectFilled(page, 390, 844);
});

test('FPS overlay is shown and updates', async ({ page }) => {
  await page.goto('/?menu=off');
  const counter = page.locator('.fps-counter');
  await expect(counter).toBeVisible();
  await expect(counter).toContainText(/^[1-9]\d* FPS/);
});

test('the FPS readout is a small chip by default and the full stats only with ?debug', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('fps')).toBeVisible();
  await expect(page.getByTestId('debug-stats')).toHaveCount(0);
  const chip = (await page.locator('.fps-counter').boundingBox())!;
  expect(chip.width).toBeLessThan(120);
  expect(chip.height).toBeLessThan(40);
  await page.goto('/?debug');
  await expect(page.getByTestId('debug-stats')).toBeVisible();
});
