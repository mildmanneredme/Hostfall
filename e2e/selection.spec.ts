import { expect, test, type Page } from '@playwright/test';

// Picking and selection on the real page: squads come from the worker snapshot, picking uses the
// camera's ground mapping (no raycasts), and rings are drawn for the selection.

async function open(page: Page) {
  await page.goto('/?debug');
  await page.waitForFunction(() => window.hostfall !== undefined);
  await page.waitForFunction(
    () => window.hostfall!.input.selection.squads().length > 0,
    undefined,
    {
      timeout: 30_000,
    },
  );
  // Freeze the sim so squads stand still while the test aims at them.
  await page.evaluate(() => window.hostfall!.bridge.setPaused(true));
  await page.waitForTimeout(400);
}

const sel = (page: Page) => page.evaluate(() => window.hostfall!.input.selection.ids());

/** Centres the camera on the first squad of `owner` at a zoom width, returns it and its screen px. */
async function frame(page: Page, owner: number, width: number | 'max') {
  return page.evaluate(
    ([ownerId, w]) => {
      const h = window.hostfall!;
      const squads = h.input.selection.squads().filter((s) => s.owner === ownerId);
      const sq = squads[0]!;
      h.camera.panTo(sq.x, sq.z);
      h.camera.setWidth(w === 'max' ? h.camera.maxViewWidth() : (w as number));
      return { id: sq.id, type: sq.type, ...h.input.selection.toScreen(sq.x, sq.z) };
    },
    [owner, width] as const,
  );
}

async function canvasBox(page: Page) {
  const box = await page.locator('canvas#game').boundingBox();
  if (!box) throw new Error('no canvas');
  return box;
}

test('click selects the squad under the pointer and draws a ring; empty ground clears', async ({
  page,
}) => {
  await open(page);
  const box = await canvasBox(page);
  const own = await frame(page, 0, 80);
  await page.waitForTimeout(200);
  const at = await page.evaluate(
    ([id]) => {
      const h = window.hostfall!;
      const s = h.input.selection.squads().find((q) => q.id === id)!;
      return h.input.selection.toScreen(s.x, s.z);
    },
    [own.id] as const,
  );
  await page.mouse.click(box.x + at.x, box.y + at.y);
  expect(await sel(page)).toEqual([own.id]);
  await expect.poll(() => page.evaluate(() => window.hostfall!.input.selection.rings())).toBe(1);

  // Shift-click the same squad toggles it off again.
  await page.keyboard.down('Shift');
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await page.keyboard.up('Shift');
  expect(await sel(page)).toEqual([]);

  await page.mouse.click(box.x + at.x, box.y + at.y);
  expect(await sel(page)).toEqual([own.id]);
  // A corner of the screen is empty ground.
  await page.mouse.click(box.x + 6, box.y + 6);
  expect(await sel(page)).toEqual([]);
  await expect.poll(() => page.evaluate(() => window.hostfall!.input.selection.rings())).toBe(0);
});

test('enemy squads cannot be selected', async ({ page }) => {
  await open(page);
  const box = await canvasBox(page);
  const enemies = await page.evaluate(
    () => window.hostfall!.input.selection.squads().filter((s) => s.owner !== 0).length,
  );
  test.skip(enemies === 0, 'the default scene has no enemy squads');
  const e = await frame(page, 1, 80);
  await page.waitForTimeout(200);
  await page.mouse.click(box.x + e.x, box.y + e.y);
  expect(await sel(page)).toEqual([]);
});

test('box select takes the own squads inside it', async ({ page }) => {
  await open(page);
  const box = await canvasBox(page);
  await frame(page, 0, 200);
  await page.waitForTimeout(200);
  const expected = await page.evaluate(() => {
    const h = window.hostfall!;
    return h.input.selection
      .squads()
      .filter((s) => s.owner === 0)
      .filter((s) => {
        const p = h.input.selection.toScreen(s.x, s.z);
        return p.x > 20 && p.y > 20 && p.x < innerWidth - 20 && p.y < innerHeight - 20;
      })
      .map((s) => s.id)
      .sort((a, b) => a - b);
  });
  expect(expected.length).toBeGreaterThan(0);
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20, { steps: 6 });
  await page.mouse.up();
  const got = (await sel(page)).sort((a, b) => a - b);
  expect(got).toEqual(expected);
});

test('selecting works at the Strategic zoom stop, where squads are icons', async ({ page }) => {
  await open(page);
  const box = await canvasBox(page);
  const own = await frame(page, 0, 'max');
  await page.waitForTimeout(300);
  const at = await page.evaluate(
    ([id]) => {
      const h = window.hostfall!;
      const s = h.input.selection.squads().find((q) => q.id === id)!;
      return h.input.selection.toScreen(s.x, s.z);
    },
    [own.id] as const,
  );
  await page.mouse.click(box.x + at.x, box.y + at.y);
  expect(await sel(page)).toContain(own.id);
  await expect
    .poll(() => page.evaluate(() => window.hostfall!.input.selection.rings()))
    .toBeGreaterThan(0);
});

test.describe('phone', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('tap selects a squad', async ({ page }) => {
    await open(page);
    const box = await canvasBox(page);
    const own = await frame(page, 0, 80);
    await page.waitForTimeout(200);
    const at = await page.evaluate(
      ([id]) => {
        const h = window.hostfall!;
        const s = h.input.selection.squads().find((q) => q.id === id)!;
        return h.input.selection.toScreen(s.x, s.z);
      },
      [own.id] as const,
    );
    await page.touchscreen.tap(box.x + at.x, box.y + at.y);
    expect(await sel(page)).toContain(own.id);
  });

  test('a tap on overlapping squads opens the chooser, and its buttons are finger sized', async ({
    page,
  }) => {
    // Software GL on a loaded CI runner can take most of the default 90 s just to open the page.
    test.slow();
    await open(page);
    const box = await canvasBox(page);
    // Zoom out until squads crowd together, then look for two own squads under 40 px apart.
    const pair = await page.evaluate(() => {
      const h = window.hostfall!;
      h.camera.setWidth(h.camera.maxViewWidth());
      const own = h.input.selection.squads().filter((q) => q.owner === 0);
      let best: { a: number; b: number; mx: number; my: number } | null = null;
      let bestD = 40;
      for (let i = 0; i < own.length; i++) {
        for (let j = i + 1; j < own.length; j++) {
          const pa = h.input.selection.toScreen(own[i]!.x, own[i]!.z);
          const pb = h.input.selection.toScreen(own[j]!.x, own[j]!.z);
          const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
          if (d < bestD) {
            bestD = d;
            best = { a: own[i]!.id, b: own[j]!.id, mx: (pa.x + pb.x) / 2, my: (pa.y + pb.y) / 2 };
          }
        }
      }
      return best;
    });
    test.skip(pair === null, 'no two own squads overlap at Strategic zoom in the default scene');
    // Let a frame draw at the new zoom before tapping.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    await page.touchscreen.tap(box.x + pair!.mx, box.y + pair!.my);
    const chooser = page.getByTestId('overlap-chooser');
    await expect(chooser).toBeVisible();
    const buttons = chooser.locator('button');
    expect(await buttons.count()).toBeGreaterThanOrEqual(2);
    for (const b of await buttons.all()) {
      const r = await b.boundingBox();
      expect(r!.width).toBeGreaterThanOrEqual(44);
      expect(r!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await sel(page)).toEqual([]);
    await buttons.first().tap();
    await expect(chooser).toBeHidden();
    expect((await sel(page)).length).toBe(1);
  });
});

test('the selection ring is actually drawn on screen, not just counted', async ({ page }) => {
  await open(page);
  const box = await canvasBox(page);
  const own = await frame(page, 0, 80);
  await page.waitForTimeout(300);
  const at = await page.evaluate(
    ([id]) => {
      const h = window.hostfall!;
      const s = h.input.selection.squads().find((q) => q.id === id)!;
      return h.input.selection.toScreen(s.x, s.z);
    },
    [own.id] as const,
  );
  // Count ring-coloured pixels (the gold of the ring) on screen. Cull-facing bugs left the ring
  // counted but invisible, which only a look at the pixels catches.
  const gold = async () => {
    const png = await page.screenshot({ clip: box });
    return page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i]! > 200 && d[i + 1]! > 150 && d[i + 2]! < 140) n++;
      }
      return n;
    }, png.toString('base64'));
  };
  const before = await gold();
  await page.mouse.click(box.x + at.x, box.y + at.y);
  expect(await sel(page)).toEqual([own.id]);
  await page.waitForTimeout(400);
  const after = await gold();
  expect(after).toBeGreaterThan(before + 40);
});
