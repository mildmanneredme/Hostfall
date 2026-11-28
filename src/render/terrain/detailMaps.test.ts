import { describe, expect, it } from 'vitest';
import { createDetailPixels, detailHeights, periodicNoise } from './detailMaps';

describe('periodic noise', () => {
  it('repeats exactly every period, in both axes', () => {
    for (const [x, y] of [
      [0.3, 1.7],
      [2.5, 3.9],
      [7.1, 0.2],
    ] as const) {
      expect(periodicNoise(x + 8, y, 8, 3)).toBeCloseTo(periodicNoise(x, y, 8, 3), 10);
      expect(periodicNoise(x, y + 8, 8, 3)).toBeCloseTo(periodicNoise(x, y, 8, 3), 10);
    }
  });
});

describe('detail map', () => {
  const size = 64;

  it('tiles without seams: the step across the wrap is no bigger than steps inside', () => {
    const h = detailHeights(size, 7);
    let inside = 0;
    let across = 0;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size - 1; i++)
        inside = Math.max(
          inside,
          Math.abs((h[j * size + i + 1] as number) - (h[j * size + i] as number)),
        );
      across = Math.max(
        across,
        Math.abs((h[j * size] as number) - (h[j * size + size - 1] as number)),
      );
    }
    expect(across).toBeLessThanOrEqual(inside * 1.0001);
    let acrossV = 0;
    let insideV = 0;
    for (let i = 0; i < size; i++) {
      acrossV = Math.max(
        acrossV,
        Math.abs((h[i] as number) - (h[(size - 1) * size + i] as number)),
      );
      for (let j = 0; j < size - 1; j++)
        insideV = Math.max(
          insideV,
          Math.abs((h[(j + 1) * size + i] as number) - (h[j * size + i] as number)),
        );
    }
    expect(acrossV).toBeLessThanOrEqual(insideV * 1.0001);
  });

  it('encodes unit-ish normals that point mostly up, and is deterministic', () => {
    const a = createDetailPixels(size, 7);
    const b = createDetailPixels(size, 7);
    expect(Array.from(a)).toEqual(Array.from(b));
    let sum = 0;
    for (let k = 0; k < size * size; k++) sum += Math.abs((a[k * 4] as number) - 128);
    expect(sum / (size * size)).toBeLessThan(40);
    expect(sum).toBeGreaterThan(0);
  });
});
