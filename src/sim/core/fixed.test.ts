import { describe, expect, it } from 'vitest';
import { isqrt } from './fixed';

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
});
