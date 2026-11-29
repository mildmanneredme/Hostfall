/**
 * Deterministic scatter of scenery (art doc 1.10): conifers, broadleaf trees and rocks placed
 * on a jittered grid, thinned by a forest mask, kept off steep ground, the map border and the
 * open battle ground in the middle. Pure CPU code with no allocation after the result: the
 * same `{size, seed, heightAt}` gives the same placements on every device.
 *
 * Every placement carries a priority in [0, 1): a quality preset keeps the placements whose
 * priority is below its density share, so Low's scenery is a subset of Medium's, and High adds
 * to it. Placements are stored per kind, sorted by chunk, so the renderer can cull by rows of
 * chunks and copy contiguous ranges.
 */
export const DECOR_KINDS = ['conifer', 'broadleaf', 'rock'] as const;
export type DecorKind = (typeof DECOR_KINDS)[number];

/** Highest density share any preset asks for; placements are generated for this and thinned. */
export const MAX_DENSITY = 1.5;
/** Side of a culling chunk, metres. */
export const CHUNK_METRES = 32;
/** Floats per placement: x, z, scale, rotation (radians). */
export const PLACE_FLOATS = 4;

const CELL = 4;
/** Slope (rise over run) above which trees do not grow. */
const MAX_TREE_SLOPE = 0.7;
/** Radius of the cleared middle (fraction of the map) and the soft edge around it. */
const CLEAR_RADIUS = 0.2;
const CLEAR_EDGE = 0.12;
/** Trees keep this far from the map border (metres). */
const BORDER = 5;

export interface KindPlacements {
  /** Placements, `PLACE_FLOATS` each, sorted by chunk (row-major, z then x). */
  readonly data: Float32Array;
  /** Priority per placement, same order. */
  readonly priority: Float32Array;
  /** First placement of each chunk, plus one past the end: `chunks * chunks + 1` entries. */
  readonly chunkStart: Uint32Array;
}

export interface DecorSet {
  readonly size: number;
  readonly chunks: number;
  readonly kinds: Readonly<Record<DecorKind, KindPlacements>>;
}

export interface ScatterOptions {
  readonly size: number;
  readonly seed: number;
  readonly heightAt: (x: number, z: number) => number;
  /** Discs kept free of trees and rocks (start bases), each with a soft edge of `CLEARING_EDGE`. */
  readonly clearings?: readonly {
    readonly x: number;
    readonly z: number;
    readonly radius: number;
  }[];
}

/** Width of the soft edge around a clearing, metres. */
export const CLEARING_EDGE = 10;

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
  return (
    (hash01(xi, yi, seed) * (1 - tx) + hash01(xi + 1, yi, seed) * tx) * (1 - ty) +
    (hash01(xi, yi + 1, seed) * (1 - tx) + hash01(xi + 1, yi + 1, seed) * tx) * ty
  );
}

interface Raw {
  x: number;
  z: number;
  scale: number;
  rot: number;
  priority: number;
  chunk: number;
}

export function scatterDecor(options: ScatterOptions): DecorSet {
  const { size, seed, heightAt } = options;
  const clearings = options.clearings ?? [];
  const chunks = Math.max(1, Math.ceil(size / CHUNK_METRES));
  const raw: Record<DecorKind, Raw[]> = { conifer: [], broadleaf: [], rock: [] };
  const cells = Math.floor((size - 2 * BORDER) / CELL);
  const centre = size / 2;

  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = BORDER + (i + hash01(i, j, seed + 1)) * CELL;
      const z = BORDER + (j + hash01(i, j, seed + 2)) * CELL;
      const dx = heightAt(x + 1.5, z) - heightAt(x - 1.5, z);
      const dz = heightAt(x, z + 1.5) - heightAt(x, z - 1.5);
      const slope = Math.hypot(dx, dz) / 3;
      const open = smooth(
        Math.min(
          1,
          Math.max(0, (Math.hypot(x - centre, z - centre) / size - CLEAR_RADIUS) / CLEAR_EDGE),
        ),
      );

      let free = 1;
      for (const c of clearings) {
        free = Math.min(
          free,
          smooth(
            Math.min(1, Math.max(0, (Math.hypot(x - c.x, z - c.z) - c.radius) / CLEARING_EDGE)),
          ),
        );
      }

      // Forest mask: two octaves of value noise, so stands are tens of metres across.
      const u = x / size;
      const v = z / size;
      const forest =
        valueNoise(u * 6, v * 6, seed + 11) * 0.65 + valueNoise(u * 14, v * 14, seed + 12) * 0.35;
      const stand = smooth(Math.min(1, Math.max(0, (forest - 0.42) / 0.2)));
      const kindRoll = hash01(i, j, seed + 3);
      const priority = hash01(i, j, seed + 4);
      const scale = 0.8 + hash01(i, j, seed + 5) * 0.55;
      const rot = hash01(i, j, seed + 6) * Math.PI * 2;
      const chunk =
        Math.min(chunks - 1, Math.floor(z / CHUNK_METRES)) * chunks +
        Math.min(chunks - 1, Math.floor(x / CHUNK_METRES));

      // Trees: probability from the stand and the open ground; kept when priority is below it.
      if (slope < MAX_TREE_SLOPE) {
        const p = stand * open * free * MAX_DENSITY * 0.85;
        if (priority < p) {
          // Conifers on higher ground, broadleaf in the lowlands, with a mix at the seam.
          const high = Math.min(1, Math.max(0, (heightAt(x, z) - 6) / 14));
          const kind: DecorKind = kindRoll < 0.25 + high * 0.55 ? 'conifer' : 'broadleaf';
          raw[kind].push({ x, z, scale, rot, priority: priority / p, chunk });
          continue;
        }
      }
      // Rocks: anywhere sparse, thick on steep ground; never in the cleared middle.
      const rockP =
        (0.025 + Math.min(1, slope / 0.6) * 0.35) * Math.max(open, 0.1) * free * MAX_DENSITY;
      const rockRoll = hash01(i, j, seed + 7);
      if (rockRoll < rockP) {
        raw.rock.push({
          x,
          z,
          scale: 0.45 + (scale - 0.8) * 1.1 + slope * 0.8,
          rot,
          priority: rockRoll / rockP,
          chunk,
        });
      }
    }
  }

  const kinds = {} as Record<DecorKind, KindPlacements>;
  for (const kind of DECOR_KINDS) {
    const list = raw[kind];
    list.sort((a, b) => a.chunk - b.chunk || a.z - b.z || a.x - b.x);
    const data = new Float32Array(list.length * PLACE_FLOATS);
    const priority = new Float32Array(list.length);
    const chunkStart = new Uint32Array(chunks * chunks + 1);
    list.forEach((p, n) => {
      data[n * 4] = p.x;
      data[n * 4 + 1] = p.z;
      data[n * 4 + 2] = p.scale;
      data[n * 4 + 3] = p.rot;
      priority[n] = p.priority;
      chunkStart[p.chunk + 1] = chunkStart[p.chunk + 1]! + 1;
    });
    for (let c = 0; c < chunks * chunks; c++)
      chunkStart[c + 1] = chunkStart[c + 1]! + chunkStart[c]!;
    kinds[kind] = { data, priority, chunkStart };
  }
  return { size, chunks, kinds };
}

/** Keeps the placements whose priority share is within `density` (0 to {@link MAX_DENSITY}). */
export function thinPlacements(
  source: KindPlacements,
  chunks: number,
  density: number,
): KindPlacements {
  const keep = Math.min(1, density / MAX_DENSITY);
  let count = 0;
  for (let n = 0; n < source.priority.length; n++) if (source.priority[n]! < keep) count++;
  const data = new Float32Array(count * PLACE_FLOATS);
  const priority = new Float32Array(count);
  const chunkStart = new Uint32Array(chunks * chunks + 1);
  let out = 0;
  for (let c = 0; c < chunks * chunks; c++) {
    for (let n = source.chunkStart[c]!; n < source.chunkStart[c + 1]!; n++) {
      if (source.priority[n]! >= keep) continue;
      data.set(source.data.subarray(n * 4, n * 4 + 4), out * 4);
      priority[out] = source.priority[n]!;
      out++;
    }
    chunkStart[c + 1] = out;
  }
  return { data, priority, chunkStart };
}

/** Canopy radius and height of a placement per kind, metres at scale 1. */
export const CANOPY: Readonly<Record<DecorKind, { radius: number; height: number }>> = {
  conifer: { radius: 1.6, height: 8 },
  broadleaf: { radius: 2.6, height: 6.5 },
  rock: { radius: 1.1, height: 1.2 },
};

/**
 * Occluder heights for the light bake: a grid of `cellMetres` cells holding the highest
 * canopy or rock surface above ground (cone profile), looked up by position. This is what
 * gives the scenery its long baked shadows and the forest floor its darkening.
 */
export function canopyHeights(set: DecorSet, cellMetres = 2): (x: number, z: number) => number {
  const n = Math.max(1, Math.ceil(set.size / cellMetres));
  const grid = new Float32Array(n * n);
  for (const kind of DECOR_KINDS) {
    const { radius, height } = CANOPY[kind];
    const data = set.kinds[kind].data;
    for (let k = 0; k < data.length; k += PLACE_FLOATS) {
      const px = data[k]!;
      const pz = data[k + 1]!;
      const s = data[k + 2]!;
      const r = radius * s;
      const h = height * s;
      const i0 = Math.max(0, Math.floor((px - r) / cellMetres));
      const i1 = Math.min(n - 1, Math.floor((px + r) / cellMetres));
      const j0 = Math.max(0, Math.floor((pz - r) / cellMetres));
      const j1 = Math.min(n - 1, Math.floor((pz + r) / cellMetres));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot((i + 0.5) * cellMetres - px, (j + 0.5) * cellMetres - pz) / r;
          if (d >= 1) continue;
          // Trunk-and-crown profile: the crown is wide and high above the ground.
          const top = h * (1 - d * 0.55);
          if (top > grid[j * n + i]!) grid[j * n + i] = top;
        }
      }
    }
  }
  return (x, z) => {
    const i = Math.min(n - 1, Math.max(0, Math.floor(x / cellMetres)));
    const j = Math.min(n - 1, Math.max(0, Math.floor(z / cellMetres)));
    return grid[j * n + i]!;
  };
}

/** The set thinned to `density` for every kind, e.g. the subset every quality preset draws. */
export function thinSet(set: DecorSet, density: number): DecorSet {
  const kinds = {} as Record<DecorKind, KindPlacements>;
  for (const kind of DECOR_KINDS)
    kinds[kind] = thinPlacements(set.kinds[kind], set.chunks, density);
  return { size: set.size, chunks: set.chunks, kinds };
}
