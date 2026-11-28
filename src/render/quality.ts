import type { DecorQuality } from './decor/decor';
import { MOBILE_FLOOR_LOD, STANDARD_LOD, type LodThresholds } from './units/lod';

/**
 * Quality presets (performance doc section 4). Each fixes the device-pixel-ratio cap and
 * the LOD thresholds; shadow mode, particle budget and post-processing join them as those
 * features arrive. Values are starting points that M1-T6 tunes on hardware.
 */
export const QUALITY_NAMES = ['low', 'medium', 'high'] as const;
export type QualityName = (typeof QUALITY_NAMES)[number];

/**
 * `combined` is Medium's single pass (tone map, grade, light bloom from one downsampled buffer);
 * `full` is High's chain (GTAO, bloom, grade, SMAA), loaded on demand.
 */
export interface PostQuality {
  readonly chain: 'combined' | 'full';
  readonly samples: number;
  readonly bloomStrength: number;
  readonly bloomThreshold: number;
}

export interface QualityPreset {
  readonly name: QualityName;
  /** Upper bound on `devicePixelRatio` used for the canvas. */
  readonly pixelRatioCap: number;
  readonly lod: LodThresholds;
  /**
   * One combined full-screen post pass (art doc 1.7). Null on Low: no render target at all.
   * `samples` is the MSAA sample count of the scene render target.
   */
  readonly post: PostQuality | null;
  /** Sun shadow map side in texels (art doc 1.4). Null on Low: baked light and blob shadows only. */
  readonly shadow: { readonly size: number } | null;
  /** Scenery density, LOD floor and grass window (art doc 1.10). */
  readonly decor: DecorQuality;
  /** Live particles (art doc section 4: 500, 1,500 and 4,000). */
  readonly particles: number;
}

export const QUALITY_PRESETS: Readonly<Record<QualityName, QualityPreset>> = {
  low: {
    name: 'low',
    pixelRatioCap: 1,
    lod: MOBILE_FLOOR_LOD,
    post: null,
    shadow: null,
    decor: { density: 0.5, coarseOnly: true, grass: null },
    particles: 500,
  },
  medium: {
    name: 'medium',
    pixelRatioCap: 1.5,
    lod: STANDARD_LOD,
    post: { chain: 'combined', samples: 2, bloomStrength: 0.12, bloomThreshold: 1 },
    shadow: { size: 2048 },
    decor: { density: 1, coarseOnly: false, grass: { spacing: 0.9, n: 84 } },
    particles: 1500,
  },
  high: {
    name: 'high',
    pixelRatioCap: 2,
    lod: { l0: 40, l1: 16, l2: 3.5 },
    post: { chain: 'full', samples: 4, bloomStrength: 0.35, bloomThreshold: 1 },
    shadow: { size: 4096 },
    decor: { density: 1.5, coarseOnly: false, grass: { spacing: 0.55, n: 132 } },
    particles: 4000,
  },
};

export function isQualityName(value: string | null | undefined): value is QualityName {
  return (QUALITY_NAMES as readonly string[]).includes(value ?? '');
}

/** The pixel ratio to render at: the device's, capped by the preset and an optional override. */
export function effectivePixelRatio(
  devicePixelRatio: number,
  preset: QualityPreset,
  overrideCap?: number,
): number {
  const cap = overrideCap !== undefined && overrideCap > 0 ? overrideCap : preset.pixelRatioCap;
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, cap);
}

/** The sparsest scenery density of any preset: what the light bake assumes is standing. */
export const LOWEST_DECOR_DENSITY = Math.min(
  ...QUALITY_NAMES.map((name) => QUALITY_PRESETS[name].decor.density),
);
