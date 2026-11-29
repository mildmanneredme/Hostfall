import { describe, expect, it } from 'vitest';
import { createTestField, fieldSize, sampleHeight } from '../terrain/heightField';
import {
  CANOPY,
  CLEARING_EDGE,
  DECOR_KINDS,
  MAX_DENSITY,
  PLACE_FLOATS,
  canopyHeights,
  scatterDecor,
  thinPlacements,
} from './scatter';

const field = createTestField(1);
const size = fieldSize(field);
const options = { size, seed: 7, heightAt: (x: number, z: number) => sampleHeight(field, x, z) };

describe('scatterDecor', () => {
  it('gives the same placements for the same seed and different ones for another', () => {
    const a = scatterDecor(options);
    const b = scatterDecor(options);
    const c = scatterDecor({ ...options, seed: 8 });
    for (const kind of DECOR_KINDS) {
      expect(Array.from(a.kinds[kind].data)).toEqual(Array.from(b.kinds[kind].data));
    }
    expect(Array.from(a.kinds.conifer.data)).not.toEqual(Array.from(c.kinds.conifer.data));
  });

  it('keeps scenery inside the map, off the cleared middle and in chunk order', () => {
    const set = scatterDecor(options);
    let total = 0;
    for (const kind of DECOR_KINDS) {
      const { data, chunkStart } = set.kinds[kind];
      expect(chunkStart[chunkStart.length - 1]).toBe(data.length / PLACE_FLOATS);
      total += data.length / PLACE_FLOATS;
      for (let c = 0; c < set.chunks * set.chunks; c++) {
        for (let n = chunkStart[c]!; n < chunkStart[c + 1]!; n++) {
          const x = data[n * 4]!;
          const z = data[n * 4 + 1]!;
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(size);
          expect(z).toBeGreaterThan(0);
          expect(z).toBeLessThan(size);
          expect(Math.floor(z / 32) * set.chunks + Math.floor(x / 32)).toBe(c);
        }
      }
    }
    expect(total).toBeGreaterThan(500);
    // Every kind appears.
    for (const kind of DECOR_KINDS) expect(set.kinds[kind].data.length).toBeGreaterThan(0);
  });

  it('thins by priority: lower density is a subset of higher', () => {
    const set = scatterDecor(options);
    const full = set.kinds.conifer;
    const half = thinPlacements(full, set.chunks, MAX_DENSITY / 2);
    const none = thinPlacements(full, set.chunks, 0);
    expect(none.data.length).toBe(0);
    expect(half.data.length).toBeLessThan(full.data.length);
    expect(half.data.length).toBeGreaterThan(0);
    const fullKeys = new Set<string>();
    for (let n = 0; n < full.data.length; n += 4)
      fullKeys.add(`${full.data[n]},${full.data[n + 1]}`);
    for (let n = 0; n < half.data.length; n += 4) {
      expect(fullKeys.has(`${half.data[n]},${half.data[n + 1]}`)).toBe(true);
    }
  });

  it('reports canopy heights above the placements', () => {
    const set = scatterDecor(options);
    const height = canopyHeights(set);
    const data = set.kinds.conifer.data;
    const s = data[2]!;
    expect(height(data[0]!, data[1]!)).toBeGreaterThan(CANOPY.conifer.height * s * 0.4);
    expect(height(size / 2, size / 2)).toBe(0);
  });

  it('keeps trees and rocks out of a clearing and leaves the rest of the map alone', () => {
    const clearing = { x: 40, z: 40, radius: 20 };
    const base = scatterDecor(options);
    const cleared = scatterDecor({ ...options, clearings: [clearing] });
    let removed = 0;
    for (const kind of DECOR_KINDS) {
      const d = cleared.kinds[kind].data;
      for (let i = 0; i < d.length; i += PLACE_FLOATS) {
        expect(Math.hypot(d[i]! - clearing.x, d[i + 1]! - clearing.z)).toBeGreaterThanOrEqual(
          clearing.radius,
        );
      }
      removed += base.kinds[kind].data.length - d.length;
      // Beyond the soft edge nothing changed: same placements, same order.
      const far = (arr: Float32Array) =>
        Array.from(arr).filter(
          (_, k) =>
            k % PLACE_FLOATS === 0 &&
            Math.hypot(arr[k]! - clearing.x, arr[k + 1]! - clearing.z) >
              clearing.radius + CLEARING_EDGE,
        );
      expect(far(d)).toEqual(far(base.kinds[kind].data));
    }
    expect(removed).toBeGreaterThan(0);
  });
});
