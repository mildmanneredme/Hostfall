import { expect, test, type Page } from '@playwright/test';

const TICK_RATE = 10; // sim ticks per game second (src/sim/core/tick.ts)

// Orders on the real page: a click on the ground becomes a Move command for the selected squads,
// stamped and executed by the worker. Order lines appear at once, before the worker has run it.

const simTick = (page: Page) => page.evaluate(() => window.hostfall!.bridge.latest()?.tick ?? 0);

/**
 * Waits on the sim's own clock: polls `done` until it holds or `gameSeconds` of game time have
 * passed, however long the runner takes on the wall clock. It gives up early only if the sim stops
 * advancing for 45 s, which is a hang, not slowness. Returns whether `done` held.
 */
async function untilSim(page: Page, done: () => Promise<boolean>, gameSeconds: number) {
  const start = await simTick(page);
  let last = start;
  let lastAdvance = Date.now();
  while (!(await done())) {
    if (last >= start + gameSeconds * TICK_RATE) return false;
    await page.waitForTimeout(500);
    const now = await simTick(page);
    if (now !== last) {
      last = now;
      lastAdvance = Date.now();
    } else if (Date.now() - lastAdvance > 45_000) {
      throw new Error(`the sim stopped advancing at tick ${now}`);
    }
  }
  return true;
}

async function open(page: Page) {
  // Orders do not depend on scale: a small march keeps the runner light and the squads uncrowded.
  await page.goto('/?debug&n=1000');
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

/** Frames the first own squad at Battle zoom and selects it by clicking it. */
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
  return { ...sq, box };
}

const squadAt = (page: Page, id: number) =>
  page.evaluate((sid) => {
    const s = window.hostfall!.input.selection.squads().find((q) => q.id === sid);
    return s ? { x: s.x, z: s.z } : null;
  }, id);

test('right-click orders the selected squad: lines show at once, the worker moves it, hold stops it', async ({
  page,
}) => {
  // Waits below are on game time, so a slow runner needs more wall-clock time, not a different test.
  test.slow();
  await open(page);
  const sq = await selectOwn(page);
  // A spot well inside the view, to the left of the squad.
  const target = await page.evaluate(
    ([x, z]) => window.hostfall!.input.selection.toScreen(x! + 28, z! + 14),
    [sq.x, sq.z] as const,
  );
  await page.mouse.click(sq.box.x + target.x, sq.box.y + target.y, { button: 'right' });

  // Feedback is immediate and local: the tracker and the line buffer know before the sim runs.
  const tracked = await page.evaluate((id) => window.hostfall!.input.orders.tracked(id), sq.id);
  expect(tracked).toHaveLength(1);
  expect(tracked[0]!.kind).toBe(0);
  await expect.poll(() => page.evaluate(() => window.hostfall!.input.orders.segments())).toBe(3);

  // Run the sim at normal speed: the squad walks to the target and the order line goes away. The
  // march scenario gives the squad a fresh order of its own on arrival, so it can leave again
  // before a slow runner samples it at the target; halfway there is a window of many seconds, and
  // the tracker (which judges arrival from snapshots) is what must then drop the order.
  await page.evaluate(() => {
    window.hostfall!.bridge.setSpeed(2);
    window.hostfall!.bridge.setPaused(false);
  });
  // The tracker drops an order by counting snapshots (the squad reaches it, is "still" for 12, or
  // makes no progress for 300, about 30 s of game time), so how long that takes on the wall clock
  // depends on the runner. Wait on the sim's own clock instead: the order line must be gone within
  // 150 game seconds, however many wall-clock seconds the runner needs to simulate them. Sampling
  // the squad "near the goal" would be a race on a slow runner, whose sim runs in bursts and can
  // carry the squad through that window between two looks. The wait gives up early only if the sim
  // stops advancing, which is a hang, not slowness.
  const trackedCount = () =>
    page.evaluate((id) => window.hostfall!.input.orders.tracked(id).length, sq.id);
  await untilSim(page, async () => (await trackedCount()) === 0, 150);
  expect(await trackedCount()).toBe(0);
  // And the order was carried out: the squad walked a good way from where it started.
  const now = (await squadAt(page, sq.id))!;
  expect(Math.hypot(now.x - sq.x, now.z - sq.z)).toBeGreaterThan(10);

  // A new order, then Hold: the squad stops where it stands and the lines clear.
  await page.evaluate(() =>
    window.hostfall!.input.emit({ type: 'contextCommand', point: { x: 5, y: 5 }, queued: false }),
  );
  await page.waitForTimeout(600);
  await page.evaluate(() => window.hostfall!.input.hold());
  expect(await page.evaluate((id) => window.hostfall!.input.orders.tracked(id).length, sq.id)).toBe(
    0,
  );
  await page.waitForTimeout(1500);
  const a = (await squadAt(page, sq.id))!;
  await page.waitForTimeout(1500);
  const b = (await squadAt(page, sq.id))!;
  expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.5);
});

test('right-drag from a selected squad is a face-and-frontage order; shift queues', async ({
  page,
}) => {
  await open(page);
  const sq = await selectOwn(page);
  const from = await page.evaluate(
    ([x, z]) => window.hostfall!.input.selection.toScreen(x! - 10, z! + 6),
    [sq.x, sq.z] as const,
  );
  const to = { x: from.x + 120, y: from.y };
  await page.mouse.move(sq.box.x + from.x, sq.box.y + from.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(sq.box.x + to.x, sq.box.y + to.y, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  const first = await page.evaluate((id) => window.hostfall!.input.orders.tracked(id), sq.id);
  expect(first).toHaveLength(1);
  expect(first[0]!.kind).toBe(3);

  // Shift-right-click appends a second order after it.
  await page.keyboard.down('Shift');
  await page.mouse.click(sq.box.x + to.x, sq.box.y + to.y + 40, { button: 'right' });
  await page.keyboard.up('Shift');
  const both = await page.evaluate((id) => window.hostfall!.input.orders.tracked(id), sq.id);
  expect(both.map((o) => o.kind)).toEqual([3, 0]);
  // Two destinations: line to the first, line to the second, a cross at each.
  expect(await page.evaluate(() => window.hostfall!.input.orders.segments())).toBe(6);
});
