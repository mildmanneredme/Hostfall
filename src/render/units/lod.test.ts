import { describe, expect, it } from 'vitest';
import {
  MOBILE_FLOOR_LOD,
  STANDARD_LOD,
  forceLodThresholds,
  pickLod,
  soldierHeightPx,
  type Lod,
} from './lod';

/** Settles from the coarsest level, the way a fresh start would. */
const settle = (px: number, t = STANDARD_LOD, from: Lod = 3): Lod => pickLod(px, t, from);

describe('soldierHeightPx', () => {
  it('scales with pixels per metre and the 55 degree pitch', () => {
    // 1,000 px across 100 m is 10 px per metre; 1.8 m * cos(55 deg) = 1.032 m.
    expect(soldierHeightPx(1000, 100)).toBeCloseTo(10.32, 1);
    expect(soldierHeightPx(1000, 50)).toBeCloseTo(20.64, 1);
  });
});

describe('pickLod thresholds (performance doc section 3)', () => {
  it('uses L0 above 48 px, L1 from 20 to 48, L2 from 4 to 20 and L3 below 4', () => {
    expect(settle(80)).toBe(0);
    expect(settle(49 * 1.1)).toBe(0);
    expect(settle(30)).toBe(1);
    expect(settle(23)).toBe(1);
    expect(settle(12)).toBe(2);
    expect(settle(7)).toBe(2);
    expect(settle(3)).toBe(3);
  });

  it('draws impostors, not icons, at the Battle stop on a 411 px portrait phone', () => {
    const px = soldierHeightPx(411, 80);
    expect(px).toBeGreaterThan(5);
    expect(settle(px)).toBe(2);
    expect(settle(px, MOBILE_FLOOR_LOD)).toBe(2);
  });

  it('forces one level whatever the soldier height', () => {
    for (const level of [0, 1, 2, 3] as const) {
      for (const px of [1, 5, 15, 40, 300]) {
        expect(pickLod(px, forceLodThresholds(level), 3)).toBe(level);
        expect(pickLod(px, forceLodThresholds(level), 0)).toBe(level);
      }
    }
  });

  it('disables L0 and starts L1 at 32 px on the mobile floor tier', () => {
    expect(settle(200, MOBILE_FLOOR_LOD)).toBe(1);
    expect(settle(40, MOBILE_FLOOR_LOD)).toBe(1);
    expect(settle(25, MOBILE_FLOOR_LOD)).toBe(2);
  });
});

describe('pickLod hysteresis', () => {
  it('does not flicker when the height rests on a boundary', () => {
    let lod: Lod = 2;
    for (const px of [20.5, 19.5, 20.5, 19.9, 21, 19]) lod = pickLod(px, STANDARD_LOD, lod);
    expect(lod).toBe(2);
    lod = 1;
    for (const px of [20.5, 19.5, 20.5, 19.9, 21, 19]) lod = pickLod(px, STANDARD_LOD, lod);
    expect(lod).toBe(1);
  });

  it('switches once the height is clearly past the boundary', () => {
    expect(pickLod(23, STANDARD_LOD, 2)).toBe(1);
    expect(pickLod(17, STANDARD_LOD, 1)).toBe(2);
  });

  it('can skip levels on a large zoom jump', () => {
    expect(pickLod(100, STANDARD_LOD, 3)).toBe(0);
    expect(pickLod(1, STANDARD_LOD, 0)).toBe(3);
  });
});
