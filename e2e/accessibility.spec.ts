import { expect, test } from '@playwright/test';

// Accessibility (M9-T6, docs/05 section 7): team palettes, interface size, reduced motion and
// keyboard-navigable menus.

const MATCH = '/?scenario=sandbox&map=open-field&n=1000&ai=easy&debug';

test('the menu is usable from the keyboard: Start is focused, one tab stop per row, arrows choose', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('menu-start')).toBeFocused();
  // Focus the chosen difficulty; the arrow keys move the choice and the focus together.
  await page.getByTestId('menu-level-normal').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('menu-level-hard')).toBeFocused();
  await expect(page.getByTestId('menu-level-hard')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight'); // wraps to the first
  await expect(page.getByTestId('menu-level-easy')).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByTestId('menu-level-hard')).toBeFocused();
  // Tab leaves the row for the next one, landing on its chosen button, not on every button.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('menu-size-medium')).toBeFocused();
  // A focused control has a visible ring.
  const outline = await page
    .getByTestId('menu-size-medium')
    .evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe('solid');
});

test('a colour-blind palette is applied, remembered, and reaches the unit colours', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('menu-palette-blue-orange').click();
  await expect(page.getByTestId('menu-palette-blue-orange')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  expect(await page.evaluate(() => localStorage.getItem('hostfall.accessibility'))).toContain(
    'blue-orange',
  );
  await page.goto(MATCH);
  await expect(page.locator('canvas#game')).toBeVisible();
  const a = await page.evaluate(() => window.hostfall?.accessibility());
  expect(a?.palette).toBe('blue-orange');
  // Seat 0 is blue (more blue than red), seat 1 orange (more red than blue).
  const [mine, foe] = a!.team as [number[], number[]];
  expect(mine![2]!).toBeGreaterThan(mine![0]!);
  expect(foe![0]!).toBeGreaterThan(foe![2]!);
});

test('interface size scales the whole HUD and keeps it on screen at every step', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(() => localStorage.setItem('hostfall.accessibility', '{"uiScale":1.4}'));
  await page.goto(MATCH);
  await expect(page.locator('canvas#game')).toBeVisible();
  expect((await page.evaluate(() => window.hostfall?.accessibility()))?.zoom).toBe('1.4');
  const hudButton = page.getByTestId('hud-zoom-in');
  await expect(hudButton).toBeVisible();
  const big = await hudButton.boundingBox();
  // Touch targets grow with the interface, never below 44 px.
  expect(big!.width).toBeGreaterThanOrEqual(44 * 1.4 - 1);
  // Nothing interactive sits outside the screen.
  const outside = await page.evaluate(
    () =>
      [...document.querySelectorAll('#overlay button, #overlay summary')]
        .filter((el) => el.checkVisibility())
        .map((el) => el.getBoundingClientRect())
        .filter(
          (r) =>
            r.width > 0 &&
            (r.left < -0.5 ||
              r.top < -0.5 ||
              r.right > innerWidth + 0.5 ||
              r.bottom > innerHeight + 0.5),
        ).length,
  );
  expect(outside).toBe(0);
  // The open settings panel scrolls inside the screen instead of running off it.
  await page.getByTestId('hud-settings').locator('summary').click();
  const panel = await page.locator('.hud-settings-body').boundingBox();
  expect(panel!.y).toBeGreaterThanOrEqual(0);
  expect(panel!.y + panel!.height).toBeLessThanOrEqual(390 + 0.5);
});

test('the interface size can be chosen in the menu and is remembered', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('menu-scale-120').click();
  await expect(page.getByTestId('menu-scale-120')).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(page.getByTestId('menu-scale-120')).toHaveAttribute('aria-checked', 'true');
  // 44 px targets stay at least that big at 80 % only if the floor is respected by the choice itself:
  // the smallest step is 80 %, which the doc allows.
  await page.getByTestId('menu-scale-80').click();
  const small = await page.getByTestId('menu-start').boundingBox();
  expect(small!.height).toBeGreaterThan(0);
});

test.describe('reduced motion', () => {
  test('follows the system setting until a choice is made', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(MATCH);
    await expect(page.locator('canvas#game')).toBeVisible();
    expect((await page.evaluate(() => window.hostfall?.accessibility()))?.calm).toBe(true);
    await ctx.close();

    const full = await browser.newContext({ reducedMotion: 'no-preference' });
    const p2 = await full.newPage();
    await p2.goto(MATCH);
    expect((await p2.evaluate(() => window.hostfall?.accessibility()))?.calm).toBe(false);
    await full.close();
  });

  test('an explicit choice beats the system setting both ways', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByTestId('menu-motion-full').click();
    await page.goto(MATCH);
    expect((await page.evaluate(() => window.hostfall?.accessibility()))?.calm).toBe(false);
    await page.goto('/');
    await page.getByTestId('menu-motion-reduced').click();
    await page.goto(MATCH);
    expect((await page.evaluate(() => window.hostfall?.accessibility()))?.calm).toBe(true);
    await ctx.close();
  });
});

test('a zoomed interface still fills its foldable segment exactly', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hostfall.accessibility', '{"uiScale":1.4}'));
  await page.goto(MATCH);
  await expect(page.locator('canvas#game')).toBeVisible();
  await page.evaluate(() => {
    const segs = [
      { x: 0, y: 0, width: 540, height: 720 },
      { x: 580, y: 0, width: 540, height: 720 },
    ];
    Object.defineProperty(window, 'viewport', { value: { segments: segs }, configurable: true });
    window.visualViewport?.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('#app')).toHaveAttribute('data-layout', 'spanned');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const r = document.querySelector('#overlay')?.getBoundingClientRect();
        return r && [r.left, r.top, r.width, r.height].map(Math.round);
      }),
    )
    .toEqual([580, 0, 540, 720]);
});

test('arrow keys in a settings row choose, and do not pan the camera', async ({ page }) => {
  await page.goto(MATCH);
  await expect(page.locator('canvas#game')).toBeVisible();
  await page.getByTestId('hud-settings').locator('summary').click();
  const before = await page.evaluate(() => window.hostfall!.camera.centreX);
  await page.getByTestId('menu-hud-quality-low').focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.hostfall!.camera.centreX)).toBeCloseTo(before, 3);
});

test('at 80% every control on screen is still at least 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(() => localStorage.setItem('hostfall.accessibility', '{"uiScale":0.8}'));
  const small = (): Promise<string[]> =>
    page.evaluate(() =>
      [...document.querySelectorAll('#overlay button, #overlay summary, #overlay a.hf-button')]
        .filter((el) => el.checkVisibility())
        .map((el) => ({
          n: (el as HTMLElement).dataset.testid ?? el.className,
          r: el.getBoundingClientRect(),
        }))
        .filter((x) => x.r.width < 43.5 || x.r.height < 43.5)
        .map((x) => `${x.n} ${x.r.width.toFixed(1)}x${x.r.height.toFixed(1)}`),
    );
  await page.goto('/');
  await expect(page.getByTestId('main-menu')).toBeVisible();
  expect(await small()).toEqual([]);
  await page.goto(MATCH);
  await expect(page.getByTestId('hud-zoom-in')).toBeVisible();
  await page.getByTestId('hud-settings').locator('summary').click();
  expect(await small()).toEqual([]);
});
