import { expect, test } from '@playwright/test';

test('a new player goes from the bare URL through the menu into a battle', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  // Every control on the menu is finger sized.
  const small = await page.evaluate(
    () =>
      [...document.querySelectorAll('[data-testid="main-menu"] button')]
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.width < 43.5 || r.height < 43.5).length,
  );
  expect(small).toBe(0);
  await page.getByTestId('menu-level-easy').click();
  await page.getByTestId('menu-size-small').click();
  await page.getByTestId('menu-start').click();
  await page.waitForURL(/scenario=sandbox/);
  expect(page.url()).toContain('ai=easy');
  expect(page.url()).toContain('n=1000');
  await expect(page.getByTestId('main-menu')).toHaveCount(0);
  await expect(page.locator('canvas#game')).toBeVisible();
});

test('a saved match is offered on the menu and opens as a replay', async ({ page }) => {
  await page.addInitScript(() => {
    const entry = {
      id: 'abc',
      savedAt: 1,
      winner: 0,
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
        checkpoints: [],
        ticks: 600,
      },
    };
    localStorage.setItem('hostfall.replays', JSON.stringify([entry]));
  });
  await page.goto('/');
  const link = page.getByTestId('menu-replay');
  await expect(link).toHaveCount(1);
  await expect(link).toContainText('Victory');
  await link.click();
  await page.waitForURL(/replay=abc/);
  await expect(page.getByTestId('main-menu')).toHaveCount(0);
  await expect(page.locator('canvas#game')).toBeVisible();
  await expect(page.getByTestId('replay-badge')).toBeVisible();
});

test('a replay that no longer matches its recording says so', async ({ page }) => {
  await page.addInitScript(() => {
    const entry = {
      id: 'old',
      savedAt: 1,
      winner: 1,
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
        ticks: 600,
      },
    };
    localStorage.setItem('hostfall.replays', JSON.stringify([entry]));
  });
  await page.goto('/?replay=old');
  await expect(page.getByTestId('replay-drifted')).toBeVisible({ timeout: 30_000 });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });
  test('the menu fits a phone without sideways scrolling', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('menu-start')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const box = await page.getByTestId('menu-start').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  });
});

test('graphics choices on the menu are remembered across a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('menu-quality-auto')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('menu-quality-low').click();
  await page.getByTestId('menu-fps-30').click();
  await expect(page.getByTestId('menu-quality-low')).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(page.getByTestId('menu-quality-low')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('menu-fps-30')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('hostfall.graphics'))).toContain('"low"');
});

test('the game is installable: manifest and icons are served', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const manifest = (await (
    await request.get(new URL(href ?? '', page.url()).toString())
  ).json()) as {
    display: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifest.display).toBe('fullscreen');
  expect(manifest.icons.some((i) => i.sizes === '192x192')).toBe(true);
  expect(manifest.icons.some((i) => i.sizes === '512x512')).toBe(true);
  for (const icon of manifest.icons) {
    const res = await request.get(new URL(icon.src, page.url()).toString());
    expect(res.ok()).toBe(true);
  }
});
