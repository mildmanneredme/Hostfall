/**
 * A light preset: everything a map's time of day changes (art doc 1.3). It is data, not code,
 * so a map can name one and later presets (overcast morning, ember dusk) are new entries.
 * Colours are linear RGB; intensities are already multiplied in.
 */
export interface LightPreset {
  readonly name: string;
  /** Unit vector towards the sun. */
  readonly sunDirection: readonly [number, number, number];
  /** Sun colour times its intensity, before tone mapping. */
  readonly sunColour: readonly [number, number, number];
  /** Hemisphere colour straight up. */
  readonly skyColour: readonly [number, number, number];
  /** Hemisphere colour straight down: the warm bounce off the ground. */
  readonly bounceColour: readonly [number, number, number];
  /** Colour distant and low things fade to; the scene background matches it. */
  readonly hazeColour: readonly [number, number, number];
  /** Share of ndotl that wraps round the terminator (0 to 1). */
  readonly wrap: number;
  /** Strength of the rim light on units and banners. */
  readonly rim: number;
  /** Height fog: full haze at or below `hazeFloor`, none at or above `hazeCeiling` (metres). */
  readonly hazeFloor: number;
  readonly hazeCeiling: number;
  /** Aerial perspective towards the top of the screen: share of haze at the far map edge. */
  readonly farHaze: number;
  /** How much a cloud shadow darkens the light it covers (0 to 1). */
  readonly cloudShadow: number;
  /** Renderer tone-mapping exposure. */
  readonly exposure: number;
}

function unit(v: readonly [number, number, number]): readonly [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Warm low sun from the west-south-west: shadows fall up and to the right on screen. */
export const GOLDEN_AFTERNOON: LightPreset = {
  name: 'Golden afternoon',
  sunDirection: unit([-0.62, 0.58, 0.42]),
  // (1.0, 0.84, 0.62) x 2.0
  sunColour: [2.0, 1.68, 1.24],
  // Sky blue x 0.9, earth bounce x 0.6: together about 0.75 of the sun's strength once the
  // hemisphere weight in the shader is applied.
  skyColour: [0.45, 0.576, 0.756],
  bounceColour: [0.27, 0.216, 0.144],
  hazeColour: [0.8, 0.83, 0.84],
  wrap: 0.2,
  rim: 1,
  hazeFloor: -28,
  hazeCeiling: 2,
  farHaze: 0.25,
  cloudShadow: 0.25,
  exposure: 0.95,
};

export const LIGHT_PRESETS: Readonly<Record<string, LightPreset>> = {
  golden: GOLDEN_AFTERNOON,
};
