import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

/** Texels per side of the tiling detail map. */
export const DETAIL_SIZE = 256;

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Periodic value noise: the lattice wraps every `period` cells, so `noise(x + period, y)`
 * equals `noise(x, y)` exactly and a texture built from it tiles without a seam.
 */
export function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const tx = fx * fx * (3 - 2 * fx);
  const ty = fy * fy * (3 - 2 * fy);
  const wrap = (v: number) => ((v % period) + period) % period;
  const x0 = wrap(xi);
  const x1 = wrap(xi + 1);
  const y0 = wrap(yi);
  const y1 = wrap(yi + 1);
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/** Heights in [0, 1] for a size by size periodic grain: broad lumps plus fine pebbles. */
export function detailHeights(size = DETAIL_SIZE, seed = 7): Float32Array {
  const out = new Float32Array(size * size);
  const octaves = [
    { cells: 4, amp: 0.5 },
    { cells: 8, amp: 0.3 },
    { cells: 16, amp: 0.2 },
    { cells: 32, amp: 0.14 },
    { cells: 64, amp: 0.08 },
  ];
  let norm = 0;
  for (const o of octaves) norm += o.amp;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let h = 0;
      for (let k = 0; k < octaves.length; k++) {
        const o = octaves[k] as { cells: number; amp: number };
        h += o.amp * periodicNoise((i / size) * o.cells, (j / size) * o.cells, o.cells, seed + k);
      }
      out[j * size + i] = h / norm;
    }
  }
  return out;
}

/**
 * The tiling detail map, RGBA8: rg is a tangent-space normal (x, z) encoded around 0.5, b is
 * a roughness offset around 0.5 (rougher in the low spots), a is the grain height. Built
 * from periodic noise, so it repeats without a seam.
 */
export function createDetailPixels(size = DETAIL_SIZE, seed = 7): Uint8Array {
  const h = detailHeights(size, seed);
  const pixels = new Uint8Array(size * size * 4);
  const at = (i: number, j: number) =>
    h[((j + size) % size) * size + ((i + size) % size)] as number;
  const strength = 6;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const dx = (at(i + 1, j) - at(i - 1, j)) * strength;
      const dz = (at(i, j + 1) - at(i, j - 1)) * strength;
      const len = Math.hypot(dx, 1, dz);
      const o = (j * size + i) * 4;
      pixels[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      pixels[o + 1] = Math.round(((-dz / len) * 0.5 + 0.5) * 255);
      const hv = at(i, j);
      pixels[o + 2] = Math.round(Math.min(1, Math.max(0, 0.5 + (0.5 - hv) * 0.8)) * 255);
      pixels[o + 3] = Math.round(hv * 255);
    }
  }
  return pixels;
}

export function createDetailTexture(size = DETAIL_SIZE, seed = 7): DataTexture {
  const texture = new DataTexture(
    createDetailPixels(size, seed),
    size,
    size,
    RGBAFormat,
    UnsignedByteType,
  );
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
