import { expect, test, type Page } from '@playwright/test';

// Desktop hotkeys, control groups and the temporary touch HUD on the real page.

async function open(page: Page) {
  await page.goto('/?debug');
  await page.waitForFunction(() => window.hostfall !== undefined);
  await page.waitForFunction(
    () => window.hostfall!.input.selection.squads().length > 0,
    undefined,
    { timeout: 30_000 },
  );
  await page.evaluate(() => window.hostfall!.bridge.setPaused(true));
  await page.waitForTimeout(400);
}

async function canvasBox(page: Page) {
  const box = await page.locator('canvas#game').boundingBox();
  if (!box) throw new Error('no canvas');
  return box;
}

async function selectOwn(page: Page) {
  const box = await canvasBox(page);
  const sq = await page.evaluate(() => {
    const h = window.hostfall!;
    const s = h.input.selection.squads().find((q) => q.owner === 0)!;
    h.camera.panTo(s.x, s.z);
    h.camera.setWidth(80);
    return { id: s.id, x: s.x, z: s.z };
  });
  await page.waitForTimeout(200);
  const at = await page.evaluate(([x, z]) => window.hostfall!.input.selection.toScreen(x!, z!), [
    sq.x,
    sq.z,
  ] as const);
  await page.mouse.click(box.x + at.x, box.y + at.y);
  expect(await page.evaluate(() => window.hostfall!.input.selection.ids())).toEqual([sq.id]);
  return sq;
}

const selected = (page: Page) => page.evaluate(() => window.hostfall!.input.selection.ids());
const intentTypes = (page: Page) =>
  page.evaluate(() => window.hostfall!.input.intents.map((i) => i.type));

test('desktop: Ctrl+1 assigns a group, 1 recalls it, Escape toggles pause', async ({ page }) => {
  await open(page);
  const sq = await selectOwn(page);
  await page.keyboard.press('Control+Digit1');
  expect(await page.evaluate(() => window.hostfall!.input.groups.size(1))).toBe(1);

  await page.getByTestId('hud-deselect').dispatchEvent('click');
  await expect.poll(() => selected(page)).toEqual([]);
  await page.keyboard.press('Digit1');
  await expect.poll(() => selected(page)).toEqual([sq.id]);

  const was = await page.evaluate(() => window.hostfall!.bridge.latest()?.paused);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.hostfall!.bridge.latest()?.paused)).toBe(!was);
});

test('desktop: A then click is an attack-move, H holds, the remap table is exposed', async ({
  page,
}) => {
  await open(page);
  const sq = await selectOwn(page);
  const box = await canvasBox(page);
  await page.keyboard.press('KeyA');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.3);
  await expect.poll(() => intentTypes(page)).toContain('attackMove');
  await page.keyboard.press('KeyH');
  expect((await selected(page))[0]).toBe(sq.id);
  expect(await page.evaluate(() => window.hostfall!.input.bindings.chords('hold'))).toEqual([
    'KeyH',
  ]);
});

test.describe('phone HUD', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('buttons are at least 44 px, zoom rocker and Deselect work', async ({ page }) => {
    await open(page);
    for (const id of [
      'hud-select',
      'hud-multi',
      'hud-paint',
      'hud-queue',
      'hud-attackMove',
      'hud-hold',
      'hud-deselect',
      'hud-zoom-in',
      'hud-zoom-out',
    ]) {
      const b = await page.getByTestId(id).boundingBox();
      expect(b, id).not.toBeNull();
      expect(b!.width, id).toBeGreaterThanOrEqual(44);
      expect(b!.height, id).toBeGreaterThanOrEqual(44);
    }
    await selectOwn(page);
    await page.evaluate(() => window.hostfall!.camera.setWidth(200));
    await page.getByTestId('hud-zoom-in').tap();
    await expect
      .poll(async () => page.evaluate(() => window.hostfall!.camera.width))
      .toBeLessThan(200);
    await page.getByTestId('hud-deselect').tap();
    await expect.poll(() => selected(page)).toEqual([]);
  });

  test('Multi toggles a mode and the settings persist', async ({ page }) => {
    await open(page);
    await page.getByTestId('hud-multi').tap();
    await expect
      .poll(() => page.evaluate(() => window.hostfall!.input.mapper.modes.multi))
      .toBe(true);
    await page.getByTestId('hud-settings').locator('summary').tap();
    await page.getByTestId('setting-haptics').check();
    await page.getByTestId('setting-edgeScroll').check();
    expect(await page.evaluate(() => window.hostfall!.input.settings())).toEqual({
      edgeScroll: true,
      haptics: true,
    });
    await page.reload();
    await page.waitForFunction(() => window.hostfall !== undefined);
    expect(await page.evaluate(() => window.hostfall!.input.settings())).toEqual({
      edgeScroll: true,
      haptics: true,
    });
  });
});
