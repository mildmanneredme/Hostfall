import type { MapDef } from '../../data/maps';
import { isqrt } from '../core/fixed';

/**
 * Ground height for the sim, in Q8 metres per nav cell (docs/01 section 3: height matters to
 * range and vision only). It is the map's hills and nothing else: the renderer adds seeded noise
 * for looks, and that noise is cosmetic and never read by game rules. The hill profile is the
 * renderer's, a smoothstep falloff, in integer maths.
 */
export interface HeightGrid {
  readonly cells: number;
  readonly cellM: number;
  readonly h: Int32Array;
}

const ONE = 65_536;

/** 1 - smoothstep(t) in Q16 for t in Q16 (0..65536). */
function falloff(t: number): number {
  const t2 = Math.trunc((t * t) / ONE);
  const t3 = Math.trunc((t2 * t) / ONE);
  return ONE - (3 * t2 - 2 * t3);
}

export function buildHeightGrid(map: MapDef): HeightGrid {
  const { cells, cellM } = map;
  const h = new Int32Array(cells * cells);
  for (const hill of map.hills) {
    const rQ = hill.r * 256;
    for (let cz = 0; cz < cells; cz++) {
      for (let cx = 0; cx < cells; cx++) {
        // Cell centre in Q8 metres.
        const x = ((2 * cx + 1) * cellM * 256) >> 1;
        const z = ((2 * cz + 1) * cellM * 256) >> 1;
        const dx = x - hill.x * 256;
        const dz = z - hill.z * 256;
        const d = isqrt(dx * dx + dz * dz);
        if (d >= rQ) continue;
        const t = Math.trunc((d * ONE) / rQ);
        h[cz * cells + cx] =
          (h[cz * cells + cx] as number) + Math.trunc((hill.h * 256 * falloff(t)) / ONE);
      }
    }
  }
  return { cells, cellM, h };
}

/** Height in Q8 metres at a Q8 position; positions outside the map clamp to the edge cell. */
export function heightAt(g: HeightGrid, x: number, z: number): number {
  const q = g.cellM * 256;
  const cx = Math.max(0, Math.min(g.cells - 1, Math.floor(x / q)));
  const cz = Math.max(0, Math.min(g.cells - 1, Math.floor(z / q)));
  return g.h[cz * g.cells + cx] as number;
}
