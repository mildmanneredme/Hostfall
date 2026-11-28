import { type HeightField, fieldSize, sampleHeight } from './heightField';

/**
 * Baked light texture (art doc 1.4), computed once at load from the heightfield: red is sun
 * visibility (terrain self-shadow with a soft edge), green is ambient occlusion, blue and
 * alpha are reserved (blue 0, alpha 255). One RGBA8 texel covers `texelMetres` of ground.
 * Static scenery therefore has long shadows and crease darkening at no per-frame cost.
 *
 * Pure CPU code, deterministic, no allocation beyond the result.
 */
export interface LightBake {
  /** Texels per side. */
  readonly size: number;
  readonly texelMetres: number;
  /** `size * size * 4` bytes, row-major, row index = z. Texel (i, j) is centred at ((i + 0.5), (j + 0.5)) * texelMetres. */
  readonly data: Uint8Array;
}

/** Width of the penumbra: how far (m) a ray must be buried before it is fully shadowed. */
const PENUMBRA = 2.5;
/** Ray steps along the sun direction. */
const SUN_STEPS = 48;
/** Directions and radii (m) of the ambient occlusion probe. */
const AO_DIRECTIONS = 8;
const AO_RADII = [3, 8, 18] as const;
/** How strongly a neighbour that stands above the texel darkens it, per metre of rise over run. */
const AO_STRENGTH = 1.1;

/**
 * Texel size the game bakes at, in metres. The source data is 2 m (terrain cells, canopy cells),
 * so 1 m texels only interpolate it while costing four times the load-time CPU; the phone
 * target for the bake is 300 ms (art doc 1.10). See docs/decisions.md.
 */
export const GAME_TEXEL_METRES = 2;

export interface BakeOptions {
  /** Metres of ground per texel (the game uses `GAME_TEXEL_METRES`; the default is 1). */
  readonly texelMetres?: number;
  /** Extra occluder height in metres at (x, z), such as trees and rocks (A-T7). */
  readonly extraHeight?: (x: number, z: number) => number;
}

/** Bakes sun visibility and ambient occlusion for `field` lit from `sun` (unit vector towards the sun). */
export function bakeLight(
  field: HeightField,
  sun: readonly [number, number, number],
  options: BakeOptions = {},
): LightBake {
  const texelMetres = options.texelMetres ?? 1;
  const extra = options.extraHeight;
  const mapSize = fieldSize(field);
  const size = Math.max(1, Math.round(mapSize / texelMetres));
  const data = new Uint8Array(size * size * 4);

  const horizontal = Math.hypot(sun[0], sun[2]);
  // Direction towards the sun on the ground plane and the rise of a ray per metre of run.
  const dx = horizontal > 1e-6 ? sun[0] / horizontal : 0;
  const dz = horizontal > 1e-6 ? sun[2] / horizontal : 0;
  const rise = horizontal > 1e-6 ? sun[1] / horizontal : 1e6;

  let maxHeight = 0;
  for (const h of field.heights) if (h > maxHeight) maxHeight = h;
  if (extra) maxHeight += 30; // generous room for tall scenery
  // A ray can only be blocked while it is below the highest ground.
  const reach = Math.min(mapSize * 1.5, (maxHeight + 1) / Math.max(rise, 1e-3));
  const sunStep = reach / SUN_STEPS;

  const height = (x: number, z: number): number =>
    sampleHeight(field, x, z) + (extra ? extra(x, z) : 0);

  const aoStepAngle = (2 * Math.PI) / AO_DIRECTIONS;
  const aoDirX = new Float64Array(AO_DIRECTIONS);
  const aoDirZ = new Float64Array(AO_DIRECTIONS);
  for (let k = 0; k < AO_DIRECTIONS; k++) {
    // Offset by half a step so no probe lines up with the grid axes.
    aoDirX[k] = Math.cos((k + 0.5) * aoStepAngle);
    aoDirZ[k] = Math.sin((k + 0.5) * aoStepAngle);
  }

  for (let j = 0; j < size; j++) {
    const z = (j + 0.5) * texelMetres;
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) * texelMetres;
      // The receiver is the ground itself: a texel under a crown is shaded by the crown above
      // it (which is also part of `height` for the ray and probe samples), not lit as if it
      // stood on top of it.
      const h0 = sampleHeight(field, x, z);
      const cover = extra ? extra(x, z) : 0;

      // Sun visibility: the deepest a ray from this texel towards the sun is buried.
      let buried = 0;
      for (let s = 1; s <= SUN_STEPS; s++) {
        const t = s * sunStep;
        const px = x + dx * t;
        const pz = z + dz * t;
        if (px < 0 || pz < 0 || px > mapSize || pz > mapSize) break;
        const over = height(px, pz) - (h0 + rise * t);
        if (over > buried) buried = over;
      }
      const visibility = 1 - Math.min(1, buried / PENUMBRA);

      // Ambient occlusion: how far neighbours rise above this texel, averaged over probes.
      let occlusion = 0;
      for (let k = 0; k < AO_DIRECTIONS; k++) {
        for (const r of AO_RADII) {
          const px = x + (aoDirX[k] as number) * r;
          const pz = z + (aoDirZ[k] as number) * r;
          const slope = (height(px, pz) - h0) / r;
          if (slope > 0) occlusion += Math.min(slope, 1);
        }
      }
      occlusion /= AO_DIRECTIONS * AO_RADII.length;
      // Standing under a crown darkens the floor too.
      occlusion += Math.min(1, cover / 4) * 0.6;
      const ao = Math.max(0, 1 - AO_STRENGTH * occlusion);

      const o = (j * size + i) * 4;
      data[o] = Math.round(visibility * 255);
      data[o + 1] = Math.round(ao * 255);
      data[o + 2] = 0;
      data[o + 3] = 255;
    }
  }
  return { size, texelMetres, data };
}

/** Sun visibility and ambient occlusion (both 0 to 1) at world (x, z), nearest texel. */
export function sampleBake(bake: LightBake, x: number, z: number): { sun: number; ao: number } {
  const i = Math.min(bake.size - 1, Math.max(0, Math.floor(x / bake.texelMetres)));
  const j = Math.min(bake.size - 1, Math.max(0, Math.floor(z / bake.texelMetres)));
  const o = (j * bake.size + i) * 4;
  return { sun: (bake.data[o] as number) / 255, ao: (bake.data[o + 1] as number) / 255 };
}
