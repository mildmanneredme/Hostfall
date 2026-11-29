import { expect, test } from '@playwright/test';

// Save and resume (M9-T5): the worker streams the match's command log, the page keeps it, and a
// new tab can pick the match up again by re-running that log.

const MATCH = '/?scenario=sandbox&map=open-field&n=1000&ai=easy&debug';

test('a match closed mid-game is offered on the menu and resumes at the saved tick', async ({
  context,
}) => {
  const first = await context.newPage();
  await first.goto(MATCH);
  await expect(first.locator('canvas#game')).toBeVisible();
  await first.waitForFunction(() => window.hostfall?.bridge.latest() !== null);
  await first.evaluate(() => window.hostfall?.bridge.setSpeed(4));
  // The first autosave lands at tick 100.
  await first.waitForFunction(() => localStorage.getItem('hostfall.autosave') !== null, null, {
    timeout: 60_000,
  });
  // Pausing (what hiding the tab does) saves again straight away.
  await first.evaluate(() => window.hostfall?.bridge.setPaused(true));
  await first.waitForTimeout(500);
  const saved = await first.evaluate(() => {
    const raw = localStorage.getItem('hostfall.autosave');
    return raw ? (JSON.parse(raw) as { replay: { ticks: number } }).replay.ticks : -1;
  });
  expect(saved).toBeGreaterThanOrEqual(100);
  await first.close(); // the tab dies mid-match

  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(page.getByTestId('menu-resume')).toContainText('Resume match');
  await page.getByTestId('menu-resume').click();
  await page.waitForURL(/resume=1/);
  // The test hooks are off in the player's URL; reopen the same match with them on.
  await page.goto(`${page.url()}&debug`);
  // It is rebuilt in the background, then waits paused at the saved tick.
  await expect(page.locator('canvas#game')).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const s = window.hostfall?.bridge.latest();
          return s ? { tick: s.tick, paused: s.paused } : null;
        }),
      { timeout: 60_000 },
    )
    .toEqual({ tick: saved, paused: true });
  await expect(page.getByTestId('loading')).toHaveCount(0);
  // The AI's seat stays the AI's: no seat switch is offered against it.
  await expect(page.getByTestId('seat-switch')).toHaveCount(0);
  // Un-pausing carries the match on from there.
  await page.evaluate(() => window.hostfall?.bridge.setPaused(false));
  await expect
    .poll(() => page.evaluate(() => window.hostfall?.bridge.latest()?.tick ?? 0))
    .toBeGreaterThan(saved);
});

test('a saved match from another version of the game says so and can be discarded', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded') !== null) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      'hostfall.autosave',
      JSON.stringify({
        savedAt: 1,
        seat: 0,
        setup: { seed: 1, soldiers: 1000, mapId: 'open-field', difficulty: 'easy', aiSeat: 1 },
        replay: {
          version: 2,
          map: 'open-field',
          seed: 1,
          players: 2,
          mapX: 1,
          mapZ: 1,
          commands: [],
          // A hash the real sim will not reach at tick 50.
          checkpoints: [[50, 12345]],
          ticks: 200,
        },
      }),
    );
  });
  await page.goto('/');
  await page.getByTestId('menu-resume').click();
  await expect(page.getByTestId('resume-failed')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('resume-discard').click();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(page.getByTestId('menu-resume')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('hostfall.autosave'))).toBeNull();
});

test('junk in the autosave slot is not offered as a match', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('hostfall.autosave', '{"junk":true}');
  });
  await page.goto('/');
  // Junk in the slot is not offered as a match.
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(page.getByTestId('menu-resume')).toHaveCount(0);
});
