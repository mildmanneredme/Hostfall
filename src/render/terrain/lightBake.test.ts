import { describe, expect, it } from 'vitest';
import { GOLDEN_AFTERNOON } from '../look/presets';
import type { HeightField } from './heightField';
import { createTestField } from './heightField';
import { bakeLight, sampleBake } from './lightBake';

const SUN = GOLDEN_AFTERNOON.sunDirection;

function field(samples: number, cell: number, f: (x: number, z: number) => number): HeightField {
  const heights = new Float32Array(samples * samples);
  for (let j = 0; j < samples; j++)
    for (let i = 0; i < samples; i++) heights[j * samples + i] = f(i * cell, j * cell);
  return { samples, cellSize: cell, heights };
}

describe('light bake', () => {
  it('lights a flat map fully and leaves no occlusion', () => {
    const bake = bakeLight(
      field(65, 2, () => 5),
      SUN,
    );
    for (let i = 0; i < bake.size * bake.size; i++) {
      expect(bake.data[i * 4]).toBe(255);
      expect(bake.data[i * 4 + 1]).toBe(255);
    }
  });

  it('shadows the lee side of a ridge, away from the sun, and lights the sun side', () => {
    // A ridge along z at x = 64, 20 m high; the sun is in the -x direction (west), so the
    // shadow falls to the east (larger x).
    const ridge = field(129, 1, (x) => 20 * Math.max(0, 1 - Math.abs(x - 64) / 6));
    const bake = bakeLight(ridge, SUN);
    const lee = sampleBake(bake, 72, 64);
    const sunSide = sampleBake(bake, 56, 64);
    expect(lee.sun).toBeLessThan(0.05);
    expect(sunSide.sun).toBeGreaterThan(0.95);
    // Far enough downwind the shadow ends.
    expect(sampleBake(bake, 120, 64).sun).toBeGreaterThan(0.95);
  });

  it('is darker (ambient occlusion) in a valley than on a peak', () => {
    const bowl = field(129, 1, (x, z) => {
      const d = Math.hypot(x - 64, z - 64);
      return Math.min(30, d * 0.8);
    });
    const peak = field(129, 1, (x, z) => 30 - Math.min(30, Math.hypot(x - 64, z - 64) * 0.8));
    const valley = sampleBake(bakeLight(bowl, SUN), 64, 64).ao;
    const top = sampleBake(bakeLight(peak, SUN), 64, 64).ao;
    expect(valley).toBeLessThan(top);
    expect(top).toBeGreaterThan(0.95);
    expect(valley).toBeLessThan(0.8);
  });

  it('is deterministic and sized from the map and texel size', () => {
    const f = createTestField(1, 65, 4);
    const a = bakeLight(f, SUN, { texelMetres: 2 });
    const b = bakeLight(f, SUN, { texelMetres: 2 });
    expect(a.size).toBe(128);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });

  it('lets extra occluders (trees, rocks) cast shadows', () => {
    const flat = field(65, 2, () => 0);
    const bake = bakeLight(flat, SUN, {
      extraHeight: (x, z) => (Math.hypot(x - 40, z - 64) < 3 ? 12 : 0),
    });
    expect(sampleBake(bake, 48, 58).sun).toBeLessThan(0.5);
    expect(sampleBake(bake, 20, 64).sun).toBeGreaterThan(0.95);
  });

  it('shades the ground under a tall canopy darker than open ground away from it', () => {
    const flat = field(129, 1, () => 5);
    // One 12 m crown, 3 m radius, at (64, 64).
    const canopy = (x: number, z: number): number => (Math.hypot(x - 64, z - 64) < 3 ? 12 : 0);
    const bake = bakeLight(flat, SUN, { extraHeight: canopy });
    const under = sampleBake(bake, 64, 64);
    // Open ground on the side away from the crown and out of its shadow (towards the sun).
    const open = sampleBake(bake, 40, 64);
    expect(open.sun).toBeGreaterThan(0.95);
    expect(open.ao).toBeGreaterThan(0.95);
    expect(under.sun).toBeLessThan(0.1);
    expect(under.ao).toBeLessThan(open.ao);
  });
});
