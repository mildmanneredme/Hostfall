import { expect, test, type Page } from '@playwright/test';

// A-T19: the production panel and resource bar show what they are fed, fit and stay clear of the
// other HUD pieces at every viewport, have finger-sized buttons, and call the actions app/ fills in.

type Hud = {
  selectedStructure: { value: unknown };
  productionActions: Record<string, (...a: number[]) => void>;
  economyState: { value: unknown };
  twoSeats: { value: boolean };
};
declare global {
  interface Window {
    hostfallHud?: unknown;
    __calls?: string[];
  }
}

const OPTIONS = [
  { unitType: 1, name: 'Fusiliers', cost: 120, cp: 4, available: true },
  { unitType: 2, name: 'Wardens', cost: 150, cp: 5, available: true },
  { unitType: 3, name: 'Bulwarks', cost: 400, cp: 12, available: false },
];

async function open(page: Page) {
  // The sandbox scenario runs the economy, so the resource bar has real numbers to show.
  await page.goto('/?debug&scenario=sandbox&n=200');
  await page.waitForFunction(
    () =>
      (window.hostfallHud as Hud | undefined)?.economyState.value !== undefined &&
      ((window.hostfallHud as Hud).economyState.value as { flux: number[] }).flux.length > 0,
    undefined,
    { timeout: 60_000 },
  );
  await page.evaluate((options) => {
    const h = window.hostfallHud as Hud;
    window.__calls = [];
    for (const name of ['train', 'cancel', 'rally', 'seat']) {
      h.productionActions[name] = (...a) => void window.__calls!.push(`${name}:${a.join(',')}`);
    }
    h.twoSeats.value = true;
    h.selectedStructure.value = {
      id: 7,
      name: 'Muster Hall',
      complete: true,
      build: 100,
      hp: 100,
      linked: true,
      producing: true,
      queued: 2,
      options,
    };
  }, OPTIONS);
}

const boxOf = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;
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

    test('panel and bar show the structure and economy, fit, and stay clear', async ({ page }) => {
      await open(page);
      await expect(page.getByTestId('structure-name')).toHaveText('Muster Hall');
      await expect(page.getByTestId('structure-status')).toHaveText('Training 2');
      const eco = await page.evaluate(
        () =>
          (window.hostfallHud as Hud).economyState.value as {
            flux: number[];
            cpUsed: number[];
            cpCap: number[];
          },
      );
      await expect(page.getByTestId('flux')).toHaveText(/^[\d,.]+k?$/);
      await expect(page.getByTestId('cp')).toHaveText(`${eco.cpUsed[0]}/${eco.cpCap[0]}`);
      await expect(page.getByTestId('train-button')).toHaveCount(3);
      await expect(page.getByTestId('train-button').nth(2)).toBeDisabled();

      const panel = await boxOf(page, 'production-panel');
      const bar = await boxOf(page, 'resource-bar');
      for (const r of [panel, bar]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(viewport.width);
        expect(r.y + r.height).toBeLessThanOrEqual(viewport.height);
      }
      for (const id of ['hud-modes', 'hud-orders', 'hud-settings', 'minimap']) {
        const box = await page.getByTestId(id).boundingBox();
        if (!box) continue;
        for (const [name, r] of [
          ['panel', panel],
          ['bar', bar],
        ] as const) {
          expect(hits(r, box), `${name} overlaps ${id}`).toBe(false);
        }
      }
      expect(hits(panel, bar)).toBe(false);

      // Every control is at least 44 CSS px each way.
      const small = await page.evaluate(
        () =>
          [
            ...document.querySelectorAll(
              '[data-testid="production-panel"] button, [data-testid="seat-switch"]',
            ),
          ]
            .map((b) => b.getBoundingClientRect())
            .filter((r) => r.width < 44 || r.height < 44).length,
      );
      expect(small).toBe(0);
    });

    test('four-digit readouts and the seat button stay inside the bar', async ({ page }) => {
      await open(page);
      await page.evaluate(() => {
        (window.hostfallHud as Hud).twoSeats.value = true;
      });
      await expect(page.getByTestId('seat-switch')).toBeVisible();
      // Worst-case text, measured in the same frame (the next snapshot would re-render it).
      const r = await page.evaluate(() => {
        document.querySelector('[data-testid="flux"]')!.textContent = '9999.9';
        document.querySelector('[data-testid="cp"]')!.textContent = '9999/9999';
        const bar = document.querySelector('[data-testid="resource-bar"]')!;
        const b = bar.getBoundingClientRect();
        const st = document.querySelector('[data-testid="hud-settings"]')?.getBoundingClientRect();
        const kids = [...bar.children].map((c) => c.getBoundingClientRect());
        return {
          clipped: kids.some((k) => k.left < b.left - 0.5 || k.right > b.right + 0.5),
          scroll: bar.scrollWidth > bar.clientWidth,
          barRight: b.right,
          settingsLeft: st ? st.left : null,
        };
      });
      expect(r.clipped).toBe(false);
      expect(r.scroll).toBe(false);
      if (r.settingsLeft !== null) expect(r.barRight).toBeLessThanOrEqual(r.settingsLeft);
    });

    test('buttons call the actions; a disabled one does nothing', async ({ page }) => {
      await open(page);
      await page.getByTestId('train-button').nth(1).click();
      await page.getByTestId('cancel-button').click();
      await page.getByTestId('rally-button').click();
      await page.getByTestId('seat-switch').click();
      await page.getByTestId('train-button').nth(2).click({ force: true });
      expect(await page.evaluate(() => window.__calls)).toEqual([
        'train:7,2',
        'cancel:7',
        'rally:7',
        'seat:1',
      ]);
    });

    test('the squad panel gives way while a structure is selected', async ({ page }) => {
      await open(page);
      await page.evaluate(() => {
        (
          window.hostfallHud as unknown as { selectedSquadInfo: { value: unknown } }
        ).selectedSquadInfo.value = [
          { id: 3, name: 'Rifles 3', count: 42, maxCount: 60, health: 0.5, morale: null },
        ];
      });
      await expect(page.getByTestId('squad-panel')).toHaveCount(0);
      await page.evaluate(() => {
        (window.hostfallHud as Hud).selectedStructure.value = null;
      });
      await expect(page.getByTestId('squad-panel')).toBeVisible();
      await expect(page.getByTestId('production-panel')).toHaveCount(0);
    });
  });
}
