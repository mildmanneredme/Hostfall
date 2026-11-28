/**
 * A light preset: everything a map's time of day changes (art doc 1.3). It is data, not code,
 * so a map can name one and later presets (overcast morning, ember dusk) are new entries.
 * Colours are linear RGB; intensities are already multiplied in.
 */
export interface LightPreset {
  readonly name: string;
  /** Unit vector towards the sun. */
  readonly sunDirection: readonly [number, number, number];
  /**
   * Sun radiance as the shaders use it: a surface facing the sun with albedo 1 reflects
   * exactly this colour (so it is the sun's irradiance divided by pi).
   */
  readonly sunColour: readonly [number, number, number];
  /** Procedural sky, baked once to the image-based-lighting environment. */
  readonly skyZenith: readonly [number, number, number];
  readonly skyHorizon: readonly [number, number, number];
  /** What the lower hemisphere shows: the warm bounce off the ground. */
  readonly skyGround: readonly [number, number, number];
  /** Radiance of the soft glow around the sun in the sky (the sun itself is a light). */
  readonly skyGlow: readonly [number, number, number];
  /** Scales the environment's diffuse and specular contribution. */
  readonly envIntensity: number;
  /** Colour distant and low things fade to; the scene background matches it. */
  readonly hazeColour: readonly [number, number, number];
  /** Height fog: full haze at or below `hazeFloor`, none at or above `hazeCeiling` (metres). */
  readonly hazeFloor: number;
  readonly hazeCeiling: number;
  /** Aerial perspective towards the top of the screen: share of haze at the far map edge. */
  readonly farHaze: number;
  /** How much a cloud shadow darkens the direct light it covers (0 to 1). */
  readonly cloudShadow: number;
  /** Renderer tone-mapping exposure. */
  readonly exposure: number;
  /** The grade applied in the post pass (Medium and High): cool shadows, warm highlights. */
  readonly grade: {
    readonly shadowTint: readonly [number, number, number];
    readonly highlightTint: readonly [number, number, number];
    readonly saturation: number;
    /** Corner darkening share; 0 is off. */
    readonly vignette: number;
  };
}

function unit(v: readonly [number, number, number]): readonly [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Warm low sun from the west-south-west: shadows fall up and to the right on screen. */
export const GOLDEN_AFTERNOON: LightPreset = {
  name: 'Golden afternoon',
  sunDirection: unit([-0.62, 0.58, 0.42]),
  sunColour: [2.0, 1.68, 1.24],
  skyZenith: [0.14, 0.28, 0.62],
  skyHorizon: [0.8, 0.83, 0.84],
  skyGround: [0.3, 0.24, 0.16],
  skyGlow: [1.2, 0.8, 0.45],
  envIntensity: 0.8,
  hazeColour: [0.8, 0.83, 0.84],
  hazeFloor: -28,
  hazeCeiling: 2,
  farHaze: 0.15,
  cloudShadow: 0.25,
  exposure: 0.58,
  grade: {
    shadowTint: [0.93, 0.98, 1.07],
    highlightTint: [1.06, 1.0, 0.92],
    saturation: 1.08,
    vignette: 0.4,
  },
};

export const LIGHT_PRESETS: Readonly<Record<string, LightPreset>> = {
  golden: GOLDEN_AFTERNOON,
};
