import { expect, test, type Page } from '@playwright/test';

// The Viewport Segments API is not in the test browser, so these specs stand in for it by giving
// the shipped location (`window.viewport.segments`, Chrome 138+) or the older one
// (`visualViewport.segments`) a list and firing a resize, which is what a fold does.
type Seg = { x: number; y: number; width: number; height: number };

async function setSegments(
  page: Page,
  segments: Seg[] | null,
  where: 'viewport' | 'visualViewport' = 'viewport',
): Promise<void> {
  await page.evaluate(
    ([segs, loc]) => {
      const target = loc === 'viewport' ? window : window.visualViewport;
      const holder = loc === 'viewport' ? { segments: segs } : null;
      if (holder) Object.defineProperty(window, 'viewport', { value: holder, configurable: true });
      else {
        // This Chromium ships window.viewport already; hide it so the older location is read.
        Object.defineProperty(window, 'viewport', { value: undefined, configurable: true });
        Object.defineProperty(target, 'segments', { value: segs, configurable: true });
      }
      window.visualViewport?.dispatchEvent(new Event('resize'));
    },
    [segments, where] as const,
  );
}

const LEFT = { x: 0, y: 0, width: 540, height: 720 };
const RIGHT = { x: 580, y: 0, width: 540, height: 720 };
const TOP = { x: 0, y: 0, width: 720, height: 400 };
const BOTTOM = { x: 0, y: 440, width: 720, height: 400 };

test.describe('foldable layouts', () => {
  test.use({ viewport: { width: 1120, height: 720 }, hasTouch: true });

  test('the older visualViewport.segments location still works', async ({ page }) => {
    await page.goto('/?scenario=sandbox&map=open-field&n=1000&ai=easy');
    await expect(page.locator('canvas#game')).toBeVisible();
    await setSegments(page, [LEFT, RIGHT], 'visualViewport');
    await expect(page.locator('#app')).toHaveAttribute('data-layout', 'spanned');
  });

  test('spanned across a vertical hinge: battlefield left, controls right, none under the hinge', async ({
    page,
  }) => {
    await page.goto('/?scenario=sandbox&map=open-field&n=1000&ai=easy');
    await expect(page.locator('canvas#game')).toBeVisible();
    await setSegments(page, [LEFT, RIGHT]);
    await expect(page.locator('#app')).toHaveAttribute('data-layout', 'spanned');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const r = document.querySelector('canvas#game')?.getBoundingClientRect();
          return r && { x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) };
        }),
      )
      .toEqual({ x: 0, w: 540, h: 720 });
    // Every button and panel sits in the second segment, none in the gap.
    const bad = await page.evaluate(
      () =>
        [...document.querySelectorAll('#overlay button, #overlay .hf-panel')]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0 && (r.left < 580 || r.right > 1120.5)).length,
    );
    expect(bad).toBe(0);
  });

  test('tabletop stacks the battlefield over the controls', async ({ page }) => {
    await page.goto('/?scenario=sandbox&map=open-field&n=1000&ai=easy');
    await expect(page.locator('canvas#game')).toBeVisible();
    await page.setViewportSize({ width: 720, height: 840 });
    await setSegments(page, [TOP, BOTTOM]);
    await expect(page.locator('#app')).toHaveAttribute('data-layout', 'tabletop');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const r = document.querySelector('canvas#game')?.getBoundingClientRect();
          return r && { y: Math.round(r.top), h: Math.round(r.height) };
        }),
      )
      .toEqual({ y: 0, h: 400 });
  });

  test('folding and unfolding keeps the match and returns to one surface', async ({ page }) => {
    await page.goto('/?scenario=sandbox&map=open-field&n=1000&ai=easy&debug');
    await expect(page.locator('canvas#game')).toBeVisible();
    await setSegments(page, [LEFT, RIGHT]);
    await expect(page.locator('#app')).toHaveAttribute('data-layout', 'spanned');
    await setSegments(page, null);
    await expect(page.locator('#app')).toHaveAttribute('data-layout', 'single');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const r = document.querySelector('canvas#game')?.getBoundingClientRect();
          return r && { w: Math.round(r.width), h: Math.round(r.height) };
        }),
      )
      .toEqual({ w: 1120, h: 720 });
    // Same page, same canvas: nothing reloaded.
    await expect(page.locator('canvas#game')).toHaveCount(1);
  });
});
