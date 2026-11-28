import { expect, test, type Page } from '@playwright/test';

// Art doc 1.9: every interactive element is at least 44 CSS px in both directions, on a
// phone-sized and a desktop-sized viewport, and the colours come from src/ui/theme.css.

async function smallestTarget(
  page: Page,
): Promise<{ count: number; worst: { tag: string; text: string; w: number; h: number } | null }> {
  return page.evaluate(() => {
    const els = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button, a[href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && el.tagName !== 'CANVAS'
      );
    });
    let worst: { tag: string; text: string; w: number; h: number } | null = null;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (!worst || Math.min(r.width, r.height) < Math.min(worst.w, worst.h)) {
        worst = {
          tag: el.tagName,
          text: (el.textContent ?? '').slice(0, 20),
          w: r.width,
          h: r.height,
        };
      }
    }
    return { count: els.length, worst };
  });
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 720 },
]) {
  test.describe(`${viewport.width} px wide`, () => {
    test.use({ viewport });

    test('bench panel buttons (ready and done) are at least 44 px', async ({ page }) => {
      await page.goto('/bench/?scene=march&soldiers=100&seconds=0.5&warmup=0&autostart=0');
      await expect(page.getByTestId('bench-start')).toBeVisible();
      let result = await smallestTarget(page);
      expect(result.count).toBeGreaterThan(0);
      expect(Math.min(result.worst!.w, result.worst!.h)).toBeGreaterThanOrEqual(44);
      await page.getByTestId('bench-start').click();
      await expect(page.getByTestId('bench-status')).toHaveText('done', { timeout: 60_000 });
      result = await smallestTarget(page);
      expect(result.count).toBeGreaterThanOrEqual(2);
      expect(Math.min(result.worst!.w, result.worst!.h)).toBeGreaterThanOrEqual(44);
    });

    test('nav debug page controls are at least 44 px', async ({ page }) => {
      await page.goto('/nav/');
      await expect(page.locator('#bar button').first()).toBeVisible();
      const result = await smallestTarget(page);
      expect(result.count).toBeGreaterThan(3);
      expect(Math.min(result.worst!.w, result.worst!.h)).toBeGreaterThanOrEqual(44);
    });

    test('the game page has no control under 44 px', async ({ page }) => {
      await page.goto('/?debug&n=0');
      await expect(page.getByTestId('fps')).toBeVisible();
      const result = await smallestTarget(page);
      if (result.worst) {
        expect(Math.min(result.worst.w, result.worst.h)).toBeGreaterThanOrEqual(44);
      }
    });
  });
}

test('theme tokens are defined and the FPS overlay uses them', async ({ page }) => {
  await page.goto('/?debug&n=0');
  await expect(page.getByTestId('fps')).toBeVisible();
  const tokens = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const panel = getComputedStyle(document.querySelector('.fps-counter')!);
    return {
      brass: root.getPropertyValue('--hf-brass').trim(),
      parchment: root.getPropertyValue('--hf-parchment').trim(),
      touch: root.getPropertyValue('--hf-touch').trim(),
      panelColour: panel.color,
      panelBorder: panel.borderTopColor,
    };
  });
  expect(tokens.brass).toBe('#c9a45c');
  expect(tokens.parchment).toBe('#ece4cf');
  expect(tokens.touch).toBe('44px');
  // Parchment text (236, 228, 207) on the panel.
  expect(tokens.panelColour).toBe('rgb(236, 228, 207)');
});
