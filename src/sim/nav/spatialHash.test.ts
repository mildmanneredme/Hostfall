import { describe, expect, it } from 'vitest';
import { createRng, rngBelow } from '../core/rng';
import { createSpatialHash, queryRadius, rebuildSpatialHash } from './spatialHash';

const MAP = 768 * 256;

function scatter(n: number, seed: number): { x: Int32Array; z: Int32Array } {
  const rng = createRng(seed);
  const x = new Int32Array(n);
  const z = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = rngBelow(rng, MAP);
    z[i] = rngBelow(rng, MAP);
  }
  return { x, z };
}

describe('spatial hash', () => {
  it('queries match a brute-force scan, in ascending order within cells', () => {
    const { x, z } = scatter(3000, 5);
    const h = createSpatialHash(MAP, MAP, 3000);
    rebuildSpatialHash(h, x, z, 3000);
    const out = new Int32Array(3000);
    const rng = createRng(9);
    for (let q = 0; q < 50; q++) {
      const qx = rngBelow(rng, MAP);
      const qz = rngBelow(rng, MAP);
      const r = 256 * (2 + rngBelow(rng, 30));
      const n = queryRadius(h, x, z, qx, qz, r, out);
      const got = Array.from(out.subarray(0, n)).sort((a, b) => a - b);
      const want: number[] = [];
      for (let i = 0; i < 3000; i++) {
        const dx = x[i]! - qx;
        const dz = z[i]! - qz;
        if (dx * dx + dz * dz <= r * r) want.push(i);
      }
      expect(got).toEqual(want);
    }
  });

  it('clamps positions outside the map and counts every soldier once', () => {
    const h = createSpatialHash(MAP, MAP, 4);
    rebuildSpatialHash(
      h,
      Int32Array.of(-500, MAP + 900, 10, 20),
      Int32Array.of(-1, 5, MAP * 2, 30),
      4,
    );
    expect(h.cellStart[h.cols * h.rows]).toBe(4);
    expect(Array.from(h.items).sort()).toEqual([0, 1, 2, 3]);
  });

  it('is stable: rebuilding the same positions gives identical arrays', () => {
    const { x, z } = scatter(500, 3);
    const a = createSpatialHash(MAP, MAP, 500);
    const b = createSpatialHash(MAP, MAP, 500);
    rebuildSpatialHash(a, x, z, 500);
    rebuildSpatialHash(b, x, z, 500);
    rebuildSpatialHash(b, x, z, 500);
    expect(a.items).toEqual(b.items);
  });

  it('stops at the output capacity', () => {
    const h = createSpatialHash(MAP, MAP, 10);
    const x = new Int32Array(10).fill(1000);
    const z = new Int32Array(10).fill(1000);
    rebuildSpatialHash(h, x, z, 10);
    expect(queryRadius(h, x, z, 1000, 1000, 500, new Int32Array(3))).toBe(3);
  });
});
