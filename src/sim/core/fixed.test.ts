import { describe, expect, it } from 'vitest';
import {
  angleDiff,
  atan2,
  clamp,
  cos,
  FP_ONE,
  hypot,
  headingOf,
  headingX,
  headingZ,
  idiv,
  isqrt,
  mulShift,
  mulShiftChecked,
  sin,
  TRIG_ONE,
} from './fixed';
import { ATAN_OCTANT, SIN_QUARTER } from './tables';

describe('isqrt', () => {
  it.each([
    [0, 0],
    [1, 1],
    [3, 1],
    [4, 2],
    [15, 3],
    [16, 4],
    [1_000_000, 1000],
    [2 ** 52, 2 ** 26],
    [2 ** 52 - 1, 2 ** 26 - 1],
  ])('isqrt(%d) = %d', (n, expected) => {
    expect(isqrt(n)).toBe(expected);
  });

  it('floors for every n up to 10,000', () => {
    for (let n = 0; n <= 10_000; n++) {
      const r = isqrt(n);
      expect(r * r).toBeLessThanOrEqual(n);
      expect((r + 1) * (r + 1)).toBeGreaterThan(n);
    }
  });

  it('treats negatives as zero', () => {
    expect(isqrt(-5)).toBe(0);
  });
});

describe('idiv', () => {
  it('truncates toward zero for every sign combination', () => {
    expect(idiv(7, 2)).toBe(3);
    expect(idiv(-7, 2)).toBe(-3);
    expect(idiv(7, -2)).toBe(-3);
    expect(idiv(-7, -2)).toBe(3);
    expect(idiv(6, 3)).toBe(2);
    expect(idiv(0, 5)).toBe(0);
  });

  it('matches exact integer division across a sweep, including large operands', () => {
    for (let a = -300; a <= 300; a++) {
      for (const b of [-7, -3, -1, 1, 2, 5, 16, 255]) {
        const q = idiv(a, b);
        const r = a - q * b;
        expect(Math.abs(r)).toBeLessThan(Math.abs(b));
        expect(r === 0 || r > 0 === a > 0).toBe(true);
      }
    }
    const a = 2 ** 53 - 1;
    for (const b of [3, 7, 65_535, 2 ** 31 - 1]) {
      const q = idiv(a, b);
      const r = a - q * b;
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(b);
    }
  });

  it('returns 0 for a zero divisor instead of Infinity', () => {
    expect(idiv(5, 0)).toBe(0);
  });
});

describe('mulShift', () => {
  it('multiplies and shifts toward zero', () => {
    expect(mulShift(3 * FP_ONE, FP_ONE / 2, 8)).toBe(Math.trunc((3 * FP_ONE) / 2));
    expect(mulShift(-5, 3, 1)).toBe(-7);
    expect(mulShift(5, 3, 1)).toBe(7);
    expect(mulShift(100 * FP_ONE, TRIG_ONE, 16)).toBe(100 * FP_ONE);
  });

  it('the checked variant throws when the product is not exact', () => {
    expect(mulShiftChecked(2 ** 20, 2 ** 20, 8)).toBe(2 ** 32);
    expect(() => mulShiftChecked(2 ** 31, 2 ** 31, 8)).toThrow(RangeError);
  });
});

describe('clamp and hypot', () => {
  it('clamps', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-5, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });

  it('hypot is the floor of the length for normal ranges', () => {
    expect(hypot(3, 4)).toBe(5);
    expect(hypot(-3, 4)).toBe(5);
    expect(hypot(0, 0)).toBe(0);
    expect(hypot(1, 1)).toBe(1);
    expect(hypot(98_304, 98_304)).toBe(Math.floor(Math.sqrt(2 * 98_304 ** 2)));
  });

  it('hypot of huge components stays close and does not overflow', () => {
    const h = hypot(2 ** 31 - 1, 2 ** 31 - 1);
    const exact = Math.sqrt(2) * (2 ** 31 - 1);
    expect(h).toBeGreaterThan(exact * 0.999999);
    expect(h).toBeLessThanOrEqual(exact);
  });
});

describe('lookup tables', () => {
  it('match a regeneration with Math (the only place Math.sin and atan appear)', () => {
    // 257 real entries plus one repeated sentinel so interpolation at the top stays in range.
    expect(SIN_QUARTER).toHaveLength(258);
    expect(ATAN_OCTANT).toHaveLength(258);
    expect(SIN_QUARTER[257]).toBe(SIN_QUARTER[256]);
    expect(ATAN_OCTANT[257]).toBe(ATAN_OCTANT[256]);
    for (let i = 0; i <= 256; i++) {
      expect(SIN_QUARTER[i]).toBe(Math.round(Math.sin((i * Math.PI) / 512) * 65536));
      expect(ATAN_OCTANT[i]).toBe(Math.round((Math.atan(i / 256) * 65536) / (2 * Math.PI)));
    }
  });
});

describe('sin and cos', () => {
  it('hit the exact values at the quadrant boundaries', () => {
    expect(sin(0)).toBe(0);
    expect(sin(16_384)).toBe(TRIG_ONE);
    expect(sin(32_768)).toBe(0);
    expect(sin(49_152)).toBe(-TRIG_ONE);
    expect(cos(0)).toBe(TRIG_ONE);
    expect(cos(16_384)).toBe(0);
    expect(cos(32_768)).toBe(-TRIG_ONE);
    expect(cos(49_152)).toBe(0);
    expect(sin(8_192)).toBe(Math.round(Math.SQRT1_2 * 65536));
  });

  it('stay within 2 Q16 steps of the real function for every brad', () => {
    let worst = 0;
    for (let a = 0; a < 65_536; a++) {
      const s = sin(a);
      const c = cos(a);
      const rad = (a * 2 * Math.PI) / 65_536;
      worst = Math.max(
        worst,
        Math.abs(s - Math.sin(rad) * 65_536),
        Math.abs(c - Math.cos(rad) * 65_536),
      );
      expect(Math.abs(s)).toBeLessThanOrEqual(TRIG_ONE);
    }
    expect(worst).toBeLessThanOrEqual(2);
  });

  it('never read outside the tables, including the top of each range', () => {
    // sin at exactly 90 degrees and atan2 at exactly 45 degrees index the last real entry.
    expect(sin(16_384)).toBe(TRIG_ONE);
    expect(Number.isInteger(sin(16_383))).toBe(true);
    expect(atan2(7, 7)).toBe(8_192);
    for (let a = 0; a < 65_536; a++) {
      expect(Number.isInteger(sin(a))).toBe(true);
      expect(Object.is(sin(a), -0)).toBe(false);
    }
  });

  it('are symmetric, periodic and accept any integer angle', () => {
    for (const a of [1, 100, 5_000, 16_383, 20_000, 40_000]) {
      expect(sin(-a)).toBe(-sin(a));
      expect(sin(a + 65_536)).toBe(sin(a));
      expect(sin(a - 3 * 65_536)).toBe(sin(a));
      expect(cos(-a)).toBe(cos(a));
    }
  });
});

describe('atan2 and headings', () => {
  it('gives the axis angles exactly', () => {
    expect(atan2(0, 1)).toBe(0);
    expect(atan2(1, 0)).toBe(16_384);
    expect(atan2(0, -1)).toBe(32_768);
    expect(atan2(-1, 0)).toBe(49_152);
    expect(atan2(1, 1)).toBe(8_192);
    expect(atan2(-1, -1)).toBe(40_960);
    expect(atan2(0, 0)).toBe(0);
  });

  it('is within 2 brads of the real atan2 over a dense sweep', () => {
    let worst = 0;
    for (let a = 0; a < 65_536; a += 7) {
      const rad = (a * 2 * Math.PI) / 65_536;
      const x = Math.round(Math.cos(rad) * 100_000);
      const y = Math.round(Math.sin(rad) * 100_000);
      const got = atan2(y, x);
      const diff = Math.abs(angleDiff(a, got));
      worst = Math.max(worst, diff);
    }
    expect(worst).toBeLessThanOrEqual(2);
  });

  it('works at tiny and huge magnitudes', () => {
    expect(atan2(1, 2)).toBeGreaterThan(0);
    expect(atan2(2 ** 30, 2 ** 30)).toBe(8_192);
    expect(atan2(-(2 ** 31), 1)).toBe(49_152);
  });

  it('headingOf uses 0 = north (-z), growing clockwise', () => {
    expect(headingOf(0, -1)).toBe(0);
    expect(headingOf(1, 0)).toBe(16_384);
    expect(headingOf(0, 1)).toBe(32_768);
    expect(headingOf(-1, 0)).toBe(49_152);
  });

  it('heading unit vectors round-trip with headingOf', () => {
    for (let h = 0; h < 65_536; h += 331) {
      const back = headingOf(headingX(h), headingZ(h));
      expect(Math.abs(angleDiff(h, back))).toBeLessThanOrEqual(2);
    }
    expect(headingX(16_384)).toBe(TRIG_ONE);
    expect(headingZ(0)).toBe(-TRIG_ONE);
    // Zero must be +0 so plain-number comparisons and hashes agree.
    expect(Object.is(headingZ(16_384), 0)).toBe(true);
    expect(Object.is(headingZ(49_152), 0)).toBe(true);
    for (let h = 0; h < 65_536; h += 97) {
      expect(Object.is(headingX(h), -0)).toBe(false);
      expect(Object.is(headingZ(h), -0)).toBe(false);
    }
  });
});

describe('angleDiff', () => {
  it('takes the short way round', () => {
    expect(angleDiff(0, 100)).toBe(100);
    expect(angleDiff(100, 0)).toBe(-100);
    expect(angleDiff(65_500, 36)).toBe(72);
    expect(angleDiff(36, 65_500)).toBe(-72);
    expect(angleDiff(0, 32_768)).toBe(-32_768);
  });
});
