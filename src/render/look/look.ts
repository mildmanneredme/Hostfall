import { Color, type IUniform, Vector3, Vector4 } from 'three';
import { GOLDEN_AFTERNOON, type LightPreset } from './presets';

/** Uniform objects shared by every lit material; each material references these, never copies. */
export interface LookUniforms {
  readonly uSun: IUniform<Vector3>;
  readonly uSunCol: IUniform<Vector3>;
  readonly uSky: IUniform<Vector3>;
  readonly uBounce: IUniform<Vector3>;
  readonly uHaze: IUniform<Vector3>;
  readonly uLightParams: IUniform<Vector4>;
  readonly uHazeParams: IUniform<Vector4>;
}

export interface Look {
  readonly preset: LightPreset;
  readonly uniforms: LookUniforms;
  /** The haze colour as a display (sRGB) colour after tone mapping: the scene background. */
  readonly background: Color;
  /** Sets the time that drives drifting cloud shadows. No allocation. */
  setTime(seconds: number): void;
}

function v3(c: readonly [number, number, number]): Vector3 {
  return new Vector3(c[0], c[1], c[2]);
}

function acesRrt(v: number): number {
  const a = v * (v + 0.0245786) - 0.000090537;
  const b = v * (0.983729 * v + 0.432951) + 0.238081;
  return a / b;
}

/**
 * A linear colour as it appears on screen after three.js's ACES filmic tone mapping at
 * `exposure` and the sRGB output transform. A port of the renderer's own chunk, so the
 * background clear colour (which the renderer does not tone-map) matches haze-tinted pixels.
 */
export function displayColour(linear: readonly [number, number, number], exposure: number): Color {
  const k = exposure / 0.6;
  const r = linear[0] * k;
  const g = linear[1] * k;
  const b = linear[2] * k;
  const ir = 0.59719 * r + 0.35458 * g + 0.04823 * b;
  const ig = 0.076 * r + 0.90834 * g + 0.01566 * b;
  const ib = 0.0284 * r + 0.13383 * g + 0.83777 * b;
  const fr = acesRrt(ir);
  const fg = acesRrt(ig);
  const fb = acesRrt(ib);
  const or = 1.60475 * fr - 0.53108 * fg - 0.07367 * fb;
  const og = -0.10208 * fr + 1.10813 * fg - 0.00605 * fb;
  const ob = -0.00327 * fr - 0.07276 * fg + 1.07602 * fb;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  // setRGB takes linear values, and the renderer converts a background colour to sRGB.
  return new Color().setRGB(clamp(or), clamp(og), clamp(ob));
}

/** Builds the shared light uniforms for a preset. `mapSize` scales the aerial perspective. */
export function createLook(mapSize: number, preset: LightPreset = GOLDEN_AFTERNOON): Look {
  const uniforms: LookUniforms = {
    uSun: { value: v3(preset.sunDirection) },
    uSunCol: { value: v3(preset.sunColour) },
    uSky: { value: v3(preset.skyColour) },
    uBounce: { value: v3(preset.bounceColour) },
    uHaze: { value: v3(preset.hazeColour) },
    uLightParams: {
      value: new Vector4(preset.wrap, preset.rim, preset.cloudShadow, preset.farHaze),
    },
    uHazeParams: { value: new Vector4(preset.hazeFloor, preset.hazeCeiling, mapSize, 0) },
  };
  const hazeParams = uniforms.uHazeParams.value;
  return {
    preset,
    uniforms,
    background: displayColour(preset.hazeColour, preset.exposure),
    setTime(seconds) {
      hazeParams.w = seconds;
    },
  };
}
