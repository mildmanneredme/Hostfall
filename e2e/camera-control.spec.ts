import { expect, test, type Page } from '@playwright/test';

// Camera control from intents on the real page: desktop mouse and keyboard, phone touch.

async function open(page: Page) {
  await page.goto('/?debug');
  await page.waitForFunction(() => window.hostfall !== undefined);
  const box = await page.locator('canvas#game').boundingBox();
  if (!box) throw new Error('no canvas');
  return box;
}

const cam = (page: Page) =>
  page.evaluate(() => {
    const c = window.hostfall!.camera;
    return { x: c.centreX, z: c.centreZ, width: c.width };
  });

test('desktop: wheel zooms about the pointer, middle drag pans', async ({ page }) => {
  const box = await open(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.evaluate(() => {
    const c = window.hostfall!.camera;
    c.panTo(384, 384);
    c.setWidth(200);
  });
  const start = await cam(page);
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await cam(page)).width).toBeLessThan(start.width);
  await page.mouse.wheel(0, 900);
  await expect.poll(async () => (await cam(page)).width).toBeGreaterThan(start.width);

  await page.evaluate(() => window.hostfall!.camera.setWidth(200));
  const before = await cam(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(cx + 120, cy + 60, { steps: 8 });
  await page.mouse.up({ button: 'middle' });
  const after = await cam(page);
  // The ground follows the pointer: dragging right and down moves the view left and up the map.
  expect(after.x).toBeLessThan(before.x);
  expect(after.z).toBeLessThan(before.z);
});

test('desktop: held keys pan, zoom keys step the named stops, edge scroll is opt-in', async ({
  page,
}) => {
  const box = await open(page);
  await page.evaluate(() => {
    const c = window.hostfall!.camera;
    c.panTo(384, 384);
    c.setWidth(200);
  });
  await page.locator('canvas#game').click({ position: { x: 100, y: 100 } });
  const start = await cam(page);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyD');
  const moved = await cam(page);
  expect(moved.x).toBeGreaterThan(start.x + 10);
  await page.waitForTimeout(150);
  expect((await cam(page)).x).toBeCloseTo(moved.x, 3);

  await page.keyboard.press('Equal');
  await expect.poll(async () => (await cam(page)).width).toBeCloseTo(80, 3);
  await page.keyboard.press('Minus');
  await expect.poll(async () => (await cam(page)).width).toBeCloseTo(200, 3);

  // Edge scroll does nothing until it is switched on.
  const base = await cam(page);
  await page.mouse.move(box.x + 3, box.y + box.height / 2);
  await page.waitForTimeout(300);
  expect((await cam(page)).x).toBeCloseTo(base.x, 3);
  await page.evaluate(() => window.hostfall!.input.camera.setEdgeScroll(true));
  await page.waitForTimeout(400);
  expect((await cam(page)).x).toBeLessThan(base.x - 5);
});

test.describe('phone', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('one-finger drag pans with inertia, two-finger pinch zooms', async ({ page }) => {
    const box = await open(page);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.evaluate(() => {
      const c = window.hostfall!.camera;
      c.panTo(384, 384);
      c.setWidth(200);
    });
    const client = await page.context().newCDPSession(page);
    // Software GL makes each CDP round trip take hundreds of ms, which would make a fast fling
    // look slow. Event times are stamped explicitly so the gesture has the speed it describes.
    let clockMs = Date.now();
    const touches = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: [number, number][]) => {
      clockMs += 16;
      return client.send('Input.dispatchTouchEvent', {
        type,
        timestamp: clockMs / 1000,
        touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
      });
    };

    const start = await cam(page);
    const drag = async (): Promise<void> => {
      await touches('touchStart', [[cx + 150, cy]]);
      for (let i = 1; i <= 8; i++) {
        await touches('touchMove', [[cx + 150 - i * 20, cy]]);
        await page.waitForTimeout(16);
      }
      await touches('touchEnd', []);
    };
    // Dragging left moves the ground left, so the view centre moves right. A slow runner can lose
    // the first touches while the page is still starting, and the pan lands on the next drawn
    // frame, which software GL can take seconds to produce: resend the drag until it registers.
    await drag();
    let sent = 1;
    await expect
      .poll(
        async () => {
          const x = (await cam(page)).x;
          if (x <= start.x + 5 && sent < 6) {
            await page.waitForTimeout(3000);
            if ((await cam(page)).x <= start.x + 5) {
              sent++;
              await drag();
            }
          }
          return (await cam(page)).x;
        },
        { timeout: 60_000, intervals: [200, 1000, 2000] },
      )
      .toBeGreaterThan(start.x + 5);
    const lifted = await cam(page);
    // Inertia keeps the camera moving after the finger lifts, then it settles.
    await expect.poll(async () => (await cam(page)).x).toBeGreaterThan(lifted.x + 1);
    // A slow frame advances the fling by at most 100 ms, and software GL on CI draws only a few
    // frames a second, so waiting in real time is flaky. Step the control on a synthetic clock.
    await page.evaluate(() => {
      const c = window.hostfall!.input.camera;
      let t = performance.now();
      for (let i = 0; i < 400 && c.coasting; i++) c.update((t += 16));
    });
    expect(await page.evaluate(() => window.hostfall!.input.camera.coasting)).toBe(false);

    const w0 = (await cam(page)).width;
    await touches('touchStart', [
      [cx - 40, cy],
      [cx + 40, cy],
    ]);
    for (let i = 1; i <= 6; i++) {
      await touches('touchMove', [
        [cx - 40 - i * 15, cy],
        [cx + 40 + i * 15, cy],
      ]);
      await page.waitForTimeout(16);
    }
    await touches('touchEnd', []);
    expect((await cam(page)).width).toBeLessThan(w0 * 0.8);
  });
});
