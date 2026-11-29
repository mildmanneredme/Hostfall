import type { DetailAtlas } from './vat';

/**
 * Detail atlas for lofted units: one tileable layer per material class, each a height field turned
 * into a normal (xy), an ambient-occlusion term and an albedo multiplier packed in one RGBA8 texel.
 * Generated deterministically at load (hash noise, no `Math.random`), so the same recipe gives the
 * same bytes. The L0 shader samples it once per fragment.
 *
 * This is procedural detail tiled by the loft's UVs, not a ray-projected bake from the high mesh
 * (docs/decisions.md 2026-11-29); a projected bake can replace the generator without touching the
 * shader or the format.
 */

export const DETAIL_QUILT = 0; // quilted cloth: puffy channels between stitched seams
export const DETAIL_WOOL = 1; // twill-woven wool
export const DETAIL_LEATHER = 2; // grained leather
export const DETAIL_STEEL = 3; // brushed, worn steel
export const DETAIL_LAYERS = 4;
export const DETAIL_SIZE = 256;

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x + 0x3c6ef372, 0x27d4eb2d) ^ Math.imul(y + 0x1b873593, 0x165667b1);
  h ^= Math.imul(seed + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Value noise on a lattice of `px` x `py` cells that wraps, so the tile repeats seamlessly. */
function tileNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wrap = (a: number, m: number): number => ((a % m) + m) % m;
  const a = hash2(wrap(x0, px), wrap(y0, py), seed);
  const b = hash2(wrap(x0 + 1, px), wrap(y0, py), seed);
  const c = hash2(wrap(x0, px), wrap(y0 + 1, py), seed);
  const d = hash2(wrap(x0 + 1, px), wrap(y0 + 1, py), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

interface Texel {
  /** Height, roughly 0 to 1. */
  h: number;
  /** Ambient occlusion, 1 is open. */
  ao: number;
  /** Albedo multiplier, 1 is unchanged. */
  tint: number;
}

type Field = (u: number, v: number) => Texel;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Quilting: one puffy channel across u (seams at u = 0), a stitched seam, fine cloth grain. */
const quilt: Field = (u, v) => {
  const d = Math.min(u, 1 - u); // distance to the seam, 0 to 0.5
  const puff = Math.sin(Math.PI * Math.min(1, d * 2.2)) ** 0.6;
  const dash = (v * 7) % 1 < 0.62 ? 1 : 0;
  const stitch = Math.exp(-((d / 0.022) ** 2)) * (0.55 + 0.45 * dash);
  const grain = tileNoise(u, v, 48, 48, 1) * 0.06 + tileNoise(u, v, 24, 24, 2) * 0.05;
  const h = puff * 0.85 - stitch * 0.28 + grain;
  return {
    h,
    ao: 0.62 + 0.38 * puff,
    tint: 1 - 0.3 * Math.exp(-((d / 0.07) ** 2)) - 0.18 * stitch + (grain - 0.055) * 0.5,
  };
};

/** Twill: diagonal ribs of the weave with a little slub noise. */
const wool: Field = (u, v) => {
  const rib = 0.5 + 0.5 * Math.sin(2 * Math.PI * (16 * u + 16 * v));
  const cross = 0.5 + 0.5 * Math.sin(2 * Math.PI * (16 * u - 16 * v));
  const slub = tileNoise(u, v, 32, 32, 3);
  const h = rib * 0.18 + cross * 0.1 + slub * 0.14;
  return { h, ao: 0.86 + 0.14 * (1 - rib * 0.5), tint: 0.9 + slub * 0.2 };
};

/** Leather: a pebbled grain with fine creases. */
const leather: Field = (u, v) => {
  const a = tileNoise(u, v, 32, 32, 4);
  const b = tileNoise(u, v, 64, 64, 5);
  const crease = tileNoise(u, v, 6, 12, 6);
  const h = a * 0.45 + b * 0.3 + (1 - Math.abs(crease - 0.5) * 2) * 0.14;
  return { h, ao: 0.8 + 0.2 * h, tint: 0.82 + a * 0.3 };
};

/** Steel: brushed along v, with pitting and worn edges. */
const steel: Field = (u, v) => {
  const brush = tileNoise(u, v, 6, 96, 7) * 0.5 + tileNoise(u, v, 12, 160, 8) * 0.35;
  const pit = tileNoise(u, v, 40, 40, 9);
  const pitted = smoothstep(0.78, 0.95, pit);
  const h = brush * 0.35 - pitted * 0.5;
  return { h, ao: 0.82 + 0.18 * (1 - pitted), tint: 0.85 + brush * 0.25 - pitted * 0.35 };
};

const FIELDS: readonly Field[] = [quilt, wool, leather, steel];
/** Target RMS tilt of the normal per layer (0 flat, 1 forty-five degrees): how steep it reads. */
const TILT: readonly number[] = [0.42, 0.3, 0.36, 0.22];

/** Builds the detail atlas. About 30 ms on a desktop for four 256 x 256 layers. */
export function createDetailAtlas(size: number = DETAIL_SIZE): DetailAtlas {
  const data = new Uint8Array(size * size * 4 * DETAIL_LAYERS);
  const height = new Float32Array(size * size);
  const ao = new Float32Array(size * size);
  const tint = new Float32Array(size * size);
  const clamp = (x: number): number => Math.min(255, Math.max(0, Math.round(x * 255)));
  for (let layer = 0; layer < DETAIL_LAYERS; layer++) {
    const field = FIELDS[layer]!;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const t = field((x + 0.5) / size, (y + 0.5) / size);
        const i = y * size + x;
        height[i] = t.h;
        ao[i] = t.ao;
        tint[i] = t.tint;
      }
    }
    // Central-difference gradient of the (wrapping) height field, scaled to the layer's target tilt.
    const gx = new Float32Array(size * size);
    const gy = new Float32Array(size * size);
    let sum = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        gx[i] = height[y * size + ((x + 1) % size)]! - height[y * size + ((x + size - 1) % size)]!;
        gy[i] = height[((y + 1) % size) * size + x]! - height[((y + size - 1) % size) * size + x]!;
        sum += gx[i]! * gx[i]! + gy[i]! * gy[i]!;
      }
    }
    const rms = Math.sqrt(sum / (size * size)) || 1;
    const k = TILT[layer]! / rms;
    const base = layer * size * size * 4;
    for (let i = 0; i < size * size; i++) {
      const o = base + i * 4;
      data[o] = clamp(0.5 - gx[i]! * k * 0.5);
      data[o + 1] = clamp(0.5 - gy[i]! * k * 0.5);
      data[o + 2] = clamp(ao[i]!);
      // Tint 1 maps to 0.5; the shader reads it back as 0.6 + 0.8 * a (0.6 to 1.4).
      data[o + 3] = clamp((tint[i]! - 0.6) / 0.8);
    }
  }
  return { size, layers: DETAIL_LAYERS, data };
}
