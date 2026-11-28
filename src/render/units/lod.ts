/**
 * Global level of detail, chosen once per frame from zoom (architecture doc section 5,
 * performance doc section 3). The camera is orthographic, so every soldier on screen has
 * the same pixel height and one decision covers the whole frame.
 */

export const LOD_L0 = 0; // full mesh, VAT at full frame rate
export const LOD_L1 = 1; // reduced mesh, VAT at half frame rate
export const LOD_L2 = 2; // camera-facing impostor quad from a pre-rendered atlas
export const LOD_L3 = 3; // soldiers not drawn: one icon per squad
export type Lod = 0 | 1 | 2 | 3;

/** Minimum soldier height in CSS pixels at which each of L0, L1 and L2 is used. */
export interface LodThresholds {
  readonly l0: number;
  readonly l1: number;
  readonly l2: number;
}

/**
 * Performance doc section 3 values. L2 starts at 4 px, not 6: at the Battle stop (80 m across)
 * a portrait phone 411 px wide shows a 5.3 px soldier, which must be an impostor, not an icon.
 */
export const STANDARD_LOD: LodThresholds = { l0: 48, l1: 20, l2: 4 };
/** Mobile floor tier: L0 disabled, L1 from 32 px. */
export const MOBILE_FLOOR_LOD: LodThresholds = { l0: Number.POSITIVE_INFINITY, l1: 32, l2: 4 };

/** Thresholds under which every soldier height lands in `level`; for benchmarks. */
export function forceLodThresholds(level: Lod): LodThresholds {
  const off = Number.POSITIVE_INFINITY;
  return { l0: level === 0 ? 0 : off, l1: level <= 1 ? 0 : off, l2: level <= 2 ? 0 : off };
}

/** Height of the placeholder soldier in metres (scale 1). */
export const SOLDIER_HEIGHT_M = 1.8;
const COS_PITCH = Math.cos((55 * Math.PI) / 180);

/** Screen height in CSS pixels of an upright soldier, for a view `viewWidthM` metres wide. */
export function soldierHeightPx(viewportWidthPx: number, viewWidthM: number): number {
  return (SOLDIER_HEIGHT_M * COS_PITCH * viewportWidthPx) / Math.max(1e-6, viewWidthM);
}

/**
 * Picks the level for `heightPx`. A boundary only moves once the height is 10% past it, so a
 * zoom that rests on a threshold does not flicker between two meshes.
 */
export function pickLod(heightPx: number, t: LodThresholds, current: Lod): Lod {
  const bounds = [t.l0, t.l1, t.l2];
  const hysteresis = 0.1;
  let lod: number = current;
  while (lod > 0 && heightPx > (bounds[lod - 1] ?? 0) * (1 + hysteresis)) lod--;
  while (lod < 3 && heightPx < (bounds[lod] ?? 0) * (1 - hysteresis)) lod++;
  return lod as Lod;
}
