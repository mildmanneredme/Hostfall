import { expect, test, type Page } from '@playwright/test';

// The DOM adapter feeding the recogniser and mapper on the real canvas. Gesture logic is covered
// by unit tests; this proves the Pointer Events wiring (capture, coordinates, buttons, wheel).

async function open(page: Page) {
  await page.goto('/?debug');
  await page.waitForFunction(() => window.hostfall !== undefined);
  const box = await page.locator('canvas#game').boundingBox();
  if (!box) throw new Error('no canvas');
  return box;
}

const intents = (page: Page) =>
  page.evaluate(() => window.hostfall!.input.intents.map((i) => ({ ...i })));

test('canvas disables browser gestures and blocks the context menu', async ({ page }) => {
  await open(page);
  const touchAction = await page
    .locator('canvas#game')
    .evaluate((el) => getComputedStyle(el).touchAction);
  expect(touchAction).toBe('none');
  const prevented = await page.locator('canvas#game').evaluate((el) => {
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(prevented).toBe(true);
});

test('mouse: click selects, right-click needs a selection, wheel zooms, box drag selects an area', async ({
  page,
}) => {
  const box = await open(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.click(cx, cy);
  await page.mouse.click(cx + 40, cy, { button: 'right' });
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -200);
  await page.mouse.move(cx - 100, cy - 80);
  await page.mouse.down();
  await page.mouse.move(cx - 20, cy - 10, { steps: 4 });
  await page.mouse.up();
  const log = await intents(page);
  const kinds = log.map((i) => i.type);
  expect(kinds).toContain('selectAt');
  // No selection exists yet, so the right click orders nothing.
  expect(kinds).not.toContain('contextCommand');
  expect(kinds).toContain('cameraZoom');
  const zoom = log.find((i) => i.type === 'cameraZoom') as { factor: number } | undefined;
  expect(zoom!.factor).toBeGreaterThan(1);
  const area = log.find((i) => i.type === 'selectArea') as { shape: { kind: string } } | undefined;
  expect(area?.shape.kind).toBe('rect');
  expect(await page.locator('canvas#game').getAttribute('data-input-mode')).toBe('mouse');
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('one-finger drag pans, touch switches the input mode, Select mode gives a lasso', async ({
    page,
  }) => {
    const box = await open(page);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const client = await page.context().newCDPSession(page);
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
      });
    const panned = async (): Promise<number> =>
      (await intents(page))
        .filter((i) => i.type === 'cameraPan')
        .reduce((a, p) => a + ((p as unknown as { dx: number }).dx ?? 0), 0);
    // A slow runner can lose the first touches while the page is still starting up, so the drag
    // is repeated until it registers instead of being sent once and waited for.
    await expect
      .poll(
        async () => {
          if ((await panned()) <= 40) {
            await touch('touchStart', cx, cy);
            for (let i = 1; i <= 5; i++) await touch('touchMove', cx + i * 12, cy);
            await touch('touchEnd', cx + 60, cy);
            await page.waitForTimeout(500);
          }
          return panned();
        },
        { timeout: 60_000, intervals: [100, 500, 1000] },
      )
      .toBeGreaterThan(40);
    expect(await page.locator('canvas#game').getAttribute('data-input-mode')).toBe('touch');

    await page.evaluate(() => {
      window.hostfall!.input.mapper.modes['select'] = true;
    });
    const lasso = async (): Promise<string | undefined> =>
      (
        (await intents(page)).find((i) => i.type === 'selectArea') as
          { shape: { kind: string } } | undefined
      )?.shape.kind;
    await expect
      .poll(
        async () => {
          if ((await lasso()) === undefined) {
            await touch('touchStart', cx, cy);
            for (let i = 1; i <= 5; i++) await touch('touchMove', cx + i * 10, cy + i * 8);
            await touch('touchEnd', cx + 50, cy + 40);
            await page.waitForTimeout(500);
          }
          return lasso();
        },
        { timeout: 60_000, intervals: [100, 500, 1000] },
      )
      .toBe('lasso');
  });
});

test('clicking the minimap moves the camera there', async ({ page }) => {
  await open(page);
  const mm = page.locator('[data-testid=minimap-canvas]');
  await expect(mm).toBeVisible();
  const before = await page.evaluate(() => ({
    x: window.hostfall!.camera.centreX,
    z: window.hostfall!.camera.centreZ,
  }));
  const box = await mm.boundingBox();
  if (!box) throw new Error('no minimap');
  // The far corner of the map, whatever the camera started on.
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.9);
  await expect
    .poll(
      async () =>
        page.evaluate(
          ([bx, bz]) => {
            const c = window.hostfall!.camera;
            return Math.hypot(c.centreX - (bx as number), c.centreZ - (bz as number));
          },
          [before.x, before.z],
        ),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(20);
});
