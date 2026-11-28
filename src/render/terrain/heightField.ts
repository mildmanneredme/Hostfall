import type { MapDef } from '../../data/maps';

/**
 * A square grid of ground heights in metres. Sample (i, j) sits at world
 * x = i * cellSize, z = j * cellSize, so the map spans [0, (samples - 1) * cellSize].
 *
 * Placeholder source for M1: real maps (heightmap PNG plus feature mask) arrive in M3-T1.
 */
export interface HeightField {
  /** Samples per side (cells per side plus one). */
  readonly samples: number;
  /** Metres between neighbouring samples. */
  readonly cellSize: number;
  /** `samples * samples` heights in metres, row-major (index = j * samples + i). */
  readonly heights: Float32Array;
}

/** Map side length in metres. */
export function fieldSize(field: HeightField): number {
  return (field.samples - 1) * field.cellSize;
}

/** Bilinear height in metres at world position (x, z), clamped to the map. */
export function sampleHeight(field: HeightField, x: number, z: number): number {
  const max = field.samples - 1;
  const fx = Math.min(max, Math.max(0, x / field.cellSize));
  const fz = Math.min(max, Math.max(0, z / field.cellSize));
  const i = Math.min(max - 1, Math.floor(fx));
  const j = Math.min(max - 1, Math.floor(fz));
  const tx = fx - i;
  const tz = fz - j;
  const n = field.samples;
  const h = field.heights;
  const h00 = h[j * n + i] ?? 0;
  const h10 = h[j * n + i + 1] ?? 0;
  const h01 = h[(j + 1) * n + i] ?? 0;
  const h11 = h[(j + 1) * n + i + 1] ?? 0;
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}

/** Deterministic 32-bit integer hash to [0, 1). */
function hash01(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = smooth(x - xi);
  const ty = smooth(y - yi);
  const a = hash01(xi, yi, seed);
  const b = hash01(xi + 1, yi, seed);
  const c = hash01(xi, yi + 1, seed);
  const d = hash01(xi + 1, yi + 1, seed);
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/**
 * Height field for a shipped map: seeded value noise plus the map's hills. Render-side only;
 * the sim never reads heights (the nav grid carries everything it needs).
 */
export function createMapField(map: MapDef): HeightField {
  const samples = map.cells + 1;
  const heights = new Float32Array(samples * samples);
  for (let j = 0; j < samples; j++) {
    for (let i = 0; i < samples; i++) {
      const x = i * map.cellM;
      const z = j * map.cellM;
      const u = i / (samples - 1);
      const v = j / (samples - 1);
      let h = 0;
      let amp = 1;
      let freq = 3;
      let norm = 0;
      for (let o = 0; o < 4; o++) {
        h += amp * valueNoise(u * freq + o * 17, v * freq + o * 31, map.seed + o);
        norm += amp;
        amp *= 0.5;
        freq *= 2;
      }
      h = (h / norm) * map.noiseM + 2;
      for (const hill of map.hills) {
        const d = Math.sqrt((x - hill.x) ** 2 + (z - hill.z) ** 2) / hill.r;
        if (d < 1) h += hill.h * (1 - smooth(d));
      }
      heights[j * samples + i] = h;
    }
  }
  return { samples, cellSize: map.cellM, heights };
}

/**
 * Procedural test map: rolling hills, a raised plateau in the north-east and a
 * shallow valley across the middle. Same seed gives the same map on every device.
 */
export function createTestField(seed = 1, samples = 193, cellSize = 2): HeightField {
  const heights = new Float32Array(samples * samples);
  for (let j = 0; j < samples; j++) {
    for (let i = 0; i < samples; i++) {
      const u = i / (samples - 1);
      const v = j / (samples - 1);
      let h = 0;
      let amp = 1;
      let freq = 3;
      let norm = 0;
      for (let o = 0; o < 4; o++) {
        h += amp * valueNoise(u * freq + o * 17, v * freq + o * 31, seed + o);
        norm += amp;
        amp *= 0.5;
        freq *= 2;
      }
      h /= norm;
      // Plateau in the north-east, valley along the middle of the map.
      const du = u - 0.78;
      const dv = v - 0.22;
      const plateau = 1 - smooth(Math.min(1, Math.sqrt(du * du + dv * dv) / 0.22));
      const valley = 1 - smooth(Math.min(1, Math.abs(v - 0.55) / 0.12));
      heights[j * samples + i] = Math.max(0, h * 24 + plateau * 14 - valley * 6 + 2);
    }
  }
  return { samples, cellSize, heights };
}
