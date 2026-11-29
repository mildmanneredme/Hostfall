import { expect, test } from '@playwright/test';

// A-T20: the ability bar appears for squads that have abilities, fits and stays clear of the other
// HUD pieces, has finger-sized buttons and calls the action app/ fills in with the slot.

type Hud = {
  selectedSquadInfo: { value: unknown };
  selectedStructure: { value: unknown };
  abilityActions: { use: (slot: number) => void };
};
declare global {
  interface Window {
    hostfallHud?: unknown;
    __slots?: number[];
  }
}

const squad = (id: number, abilities: (string | null)[]) => ({
  id,
  name: `Squad ${id}`,
  count: 40,
  maxCount: 60,
  health: 0.7,
  morale: null,
  abilities,
});

const hits = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 720 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('buttons fit, stay clear, are finger-sized and call the action', async ({ page }) => {
      await page.goto('/?debug');
      await page.waitForFunction(() => window.hostfallHud !== undefined);
      await page.evaluate(() => {
        const h = window.hostfallHud as Hud;
        window.__slots = [];
        h.abilityActions.use = (slot) => void window.__slots!.push(slot);
        h.selectedSquadInfo.value = [
          {
            id: 3,
            name: 'Squad 3',
            count: 40,
            maxCount: 60,
            health: 0.7,
            morale: null,
            abilities: ['brace', 'deploy'],
          },
        ];
      });
      const buttons = page.getByTestId('ability-button');
      await expect(buttons).toHaveCount(2);
      await expect(buttons.nth(0)).toHaveText('Brace');
      await expect(buttons.nth(0)).toHaveAttribute('aria-pressed', 'false');
      await expect(buttons.nth(1)).toHaveText('Pack');

      // Worst-case labels, measured in the same frame the text changes.
      const worst = await page.evaluate(() => {
        const [a, b] = [...document.querySelectorAll('[data-testid="ability-button"]')];
        a!.textContent = 'Volley loaded';
        b!.textContent = 'Deploy';
        return [a!, b!].map((e) => e.getBoundingClientRect().toJSON());
      });
      const panel = (await page.getByTestId('squad-panel').boundingBox())!;
      const rects = [...worst, (await page.getByTestId('ability-bar').boundingBox())!] as {
        x: number;
        y: number;
        width: number;
        height: number;
      }[];
      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(viewport.width);
        expect(r.y + r.height).toBeLessThanOrEqual(viewport.height);
        expect(hits(r, panel), 'overlaps the squad panel').toBe(false);
      }
      for (const id of ['hud-modes', 'hud-orders', 'hud-settings', 'minimap']) {
        const box = await page.getByTestId(id).boundingBox();
        if (!box) continue;
        for (const r of rects) expect(hits(r, box), `overlaps ${id}`).toBe(false);
      }
      for (const r of worst) {
        expect(r.width).toBeGreaterThanOrEqual(44);
        expect(r.height).toBeGreaterThanOrEqual(44);
      }

      await page.evaluate(() => {
        (window.hostfallHud as Hud).selectedSquadInfo.value = [
          {
            id: 3,
            name: 'Squad 3',
            count: 40,
            maxCount: 60,
            health: 0.7,
            morale: null,
            abilities: ['brace', 'deploy'],
          },
        ];
      });
      await page.getByTestId('ability-button').nth(1).click();
      await page.getByTestId('ability-button').nth(0).click();
      expect(await page.evaluate(() => window.__slots)).toEqual([1, 0]);
    });

    test('no bar without abilities, and it gives way to a selected structure', async ({ page }) => {
      await page.goto('/?debug');
      await page.waitForFunction(() => window.hostfallHud !== undefined);
      await page.evaluate(
        (s) => {
          (window.hostfallHud as Hud).selectedSquadInfo.value = [{ ...s, abilities: [null, null] }];
        },
        squad(1, []),
      );
      await expect(page.getByTestId('squad-panel')).toBeVisible();
      await expect(page.getByTestId('ability-bar')).toHaveCount(0);
      await page.evaluate(
        (s) => {
          const h = window.hostfallHud as Hud;
          h.selectedSquadInfo.value = [s];
          h.selectedStructure.value = null;
        },
        squad(1, ['brace']),
      );
      await expect(page.getByTestId('ability-bar')).toBeVisible();
      await page.evaluate(() => {
        (window.hostfallHud as Hud).selectedStructure.value = {
          id: 7,
          name: 'Muster Hall',
          complete: true,
          build: 100,
          hp: 100,
          linked: true,
          producing: false,
          queued: 0,
          options: [],
        };
      });
      await expect(page.getByTestId('ability-bar')).toHaveCount(0);
    });
  });
}
