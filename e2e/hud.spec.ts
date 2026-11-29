import { expect, test } from '@playwright/test';

// A-T15: squad info panel and minimap frame sit on screen without overlapping each other, hold
// no controls (so nothing smaller than 44 px and nothing hover-only), and show what they are fed.

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('panels render, fit and do not overlap', async ({ page }) => {
      await page.goto('/?debug');
      await page.waitForFunction(
        () => (window as unknown as { hostfallHud?: unknown }).hostfallHud !== undefined,
      );
      await page.evaluate(() => {
        const h = (
          window as unknown as {
            hostfallHud: { selectedSquadInfo: { value: unknown } };
          }
        ).hostfallHud;
        h.selectedSquadInfo.value = [
          { id: 3, name: 'Rifles 3', count: 42, maxCount: 60, health: 0.5, morale: 0.8 },
          { id: 4, name: 'Rifles 4', count: 60, maxCount: 60, health: 1, morale: null },
        ];
      });
      const panel = page.getByTestId('squad-panel');
      await expect(panel).toBeVisible();
      await expect(page.getByTestId('squad-strength')).toHaveText('42 / 60');
      await expect(page.getByTestId('squad-health')).toHaveAttribute('aria-valuenow', '50');
      await expect(page.getByTestId('squad-more')).toContainText('+1 more');
      const mini = page.getByTestId('minimap');
      await expect(mini).toBeVisible();
      const a = (await panel.boundingBox())!;
      const b = (await mini.boundingBox())!;
      for (const r of [a, b]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(viewport.width);
        expect(r.y + r.height).toBeLessThanOrEqual(viewport.height);
      }
      const overlap =
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlap).toBe(false);
      // Clear of the touch HUD's buttons.
      for (const id of ['hud-modes', 'hud-orders', 'hud-settings']) {
        const box = await page.getByTestId(id).boundingBox();
        if (!box) continue;
        for (const r of [a, b]) {
          const hit =
            r.x < box.x + box.width &&
            box.x < r.x + r.width &&
            r.y < box.y + box.height &&
            box.y < r.y + r.height;
          expect(hit, `HUD panel overlaps ${id}`).toBe(false);
        }
      }
      // The empty frame lets map taps through.
      const pe = await page.evaluate(
        () => getComputedStyle(document.querySelector('[data-testid="minimap"]')!).pointerEvents,
      );
      expect(pe).toBe('none');
      // No controls inside either panel.
      const controls = await page.evaluate(
        () =>
          document.querySelectorAll(
            '[data-testid="squad-panel"] button, [data-testid="minimap"] button, [data-testid="minimap"] a, [data-testid="squad-panel"] a',
          ).length,
      );
      expect(controls).toBe(0);
      // The canvas slot is registered for the camera owner.
      const slot = await page.evaluate(
        () =>
          (window as unknown as { hostfallHud: { minimapCanvas: { value: unknown } } }).hostfallHud
            .minimapCanvas.value instanceof HTMLCanvasElement,
      );
      expect(slot).toBe(true);
    });
  });
}
