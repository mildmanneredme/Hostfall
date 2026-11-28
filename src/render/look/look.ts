import {
  Color,
  type CubeTexture,
  DataTexture,
  type IUniform,
  LinearFilter,
  RGBAFormat,
  type ShaderMaterial,
  Matrix4,
  type Texture,
  UnsignedByteType,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import type { LightBake } from '../terrain/lightBake';
import { GOLDEN_AFTERNOON, type LightPreset } from './presets';
import { bakeSkyEnvironment } from './sky';

/** Uniform objects shared by every lit material; each material references these, never copies. */
export interface LookUniforms {
  readonly uSun: IUniform<Vector3>;
  readonly uSunCol: IUniform<Vector3>;
  readonly uHaze: IUniform<Vector3>;
  /** x: haze floor, y: haze ceiling, z: map size, w: cloud drift time (s). */
  readonly uHazeParams: IUniform<Vector4>;
  /** x: far haze share, y: cloud shadow strength, z: environment intensity, w: max env mip. */
  readonly uLookParams: IUniform<Vector4>;
  readonly uEnv: IUniform<CubeTexture | null>;
  /** Hemisphere ambient for the Low path: sky colour above, ground bounce below. */
  readonly uSky: IUniform<Vector3>;
  readonly uBounce: IUniform<Vector3>;
  /** Baked sun visibility (r) and ambient occlusion (g) over the whole map. */
  readonly uLightTex: IUniform<DataTexture>;
  /** Sun shadow map: depth texture, world to sun clip matrix, and params (see lightingGlsl). */
  readonly uShadowMap: IUniform<Texture | null>;
  readonly uShadowMatrix: IUniform<Matrix4>;
  readonly uShadowParams: IUniform<Vector4>;
}

export interface Look {
  readonly preset: LightPreset;
  readonly uniforms: LookUniforms;
  /** Linear haze colour, for a background drawn into a linear target. */
  readonly hazeLinear: Color;
  /** The haze colour as it appears on screen after tone mapping: the background on Low. */
  readonly hazeDisplay: Color;
  /**
   * Registers a lit material: it shares the look's shader defines, so switching the Low path
   * recompiles it. Every material that includes the lighting chunk must be bound.
   */
  bind(material: ShaderMaterial): void;
  /** Low path (art doc 1.3): cheap wrap lighting and hemisphere ambient, no cubemap or GGX. */
  setLowPath(on: boolean): void;
  readonly lowPath: boolean;
  /** Shadow filter: 3x3 taps on High, 2x2 otherwise. Recompiles bound materials on change. */
  setShadowFilter(high: boolean): void;
  /** Replaces the baked light texture (the default is fully lit and unoccluded). */
  setLightBake(bake: LightBake): void;
  /** Sets the time that drives drifting cloud shadows. No allocation. */
  setTime(seconds: number): void;
  dispose(): void;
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
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return new Color().setRGB(
    clamp(1.60475 * fr - 0.53108 * fg - 0.07367 * fb),
    clamp(-0.10208 * fr + 1.10813 * fg - 0.00605 * fb),
    clamp(-0.00327 * fr - 0.07276 * fg + 1.07602 * fb),
  );
}

function lightTexture(size: number, data: Uint8Array): DataTexture {
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export interface LookOptions {
  readonly preset?: LightPreset;
  /** Bakes the sky environment at load. Without it (unit tests) the environment is empty. */
  readonly renderer?: WebGLRenderer;
}

/** Builds the shared light uniforms for a preset. `mapSize` scales the aerial perspective. */
export function createLook(mapSize: number, options: LookOptions = {}): Look {
  const preset = options.preset ?? GOLDEN_AFTERNOON;
  const target = options.renderer ? bakeSkyEnvironment(options.renderer, preset) : null;
  // The PMREM allocates a shortened mip chain (it stops at small faces), so read the real count.
  const maxMip = target ? Math.max(0, target.texture.mipmaps.length - 1) : 0;
  const uniforms: LookUniforms = {
    uSun: { value: v3(preset.sunDirection) },
    uSunCol: { value: v3(preset.sunColour) },
    uHaze: { value: v3(preset.hazeColour) },
    uHazeParams: { value: new Vector4(preset.hazeFloor, preset.hazeCeiling, mapSize, 0) },
    uLookParams: {
      value: new Vector4(preset.farHaze, preset.cloudShadow, preset.envIntensity, maxMip),
    },
    uEnv: { value: (target?.texture as CubeTexture | undefined) ?? null },
    // Half sky, half horizon for the upper hemisphere (the sky dome's average as seen from a
    // surface), the ground colour below.
    uSky: {
      value: new Vector3(
        (preset.skyZenith[0] + preset.skyHorizon[0]) / 2,
        (preset.skyZenith[1] + preset.skyHorizon[1]) / 2,
        (preset.skyZenith[2] + preset.skyHorizon[2]) / 2,
      ),
    },
    uBounce: { value: v3(preset.skyGround) },
    uLightTex: { value: lightTexture(1, new Uint8Array([255, 255, 0, 255])) },
    uShadowMap: { value: null },
    uShadowMatrix: { value: new Matrix4() },
    uShadowParams: { value: new Vector4(0, 0, 0, 0) },
  };
  const defines: Record<string, string> = {};
  const bound = new Set<ShaderMaterial>();
  const hazeParams = uniforms.uHazeParams.value;
  return {
    preset,
    uniforms,
    lowPath: false,
    bind(material) {
      material.defines = defines;
      bound.add(material);
      material.addEventListener('dispose', () => bound.delete(material));
    },
    setLowPath(on) {
      if (on === (this as { lowPath: boolean }).lowPath) return;
      (this as { lowPath: boolean }).lowPath = on;
      if (on) defines['LOOK_LOW'] = '';
      else delete defines['LOOK_LOW'];
      for (const m of bound) m.needsUpdate = true;
    },
    setShadowFilter(high) {
      if (high === 'SHADOW_HIGH' in defines) return;
      if (high) defines['SHADOW_HIGH'] = '';
      else delete defines['SHADOW_HIGH'];
      for (const m of bound) m.needsUpdate = true;
    },
    hazeLinear: new Color().setRGB(...preset.hazeColour),
    hazeDisplay: displayColour(preset.hazeColour, preset.exposure),
    setLightBake(bake) {
      uniforms.uLightTex.value.dispose();
      uniforms.uLightTex.value = lightTexture(bake.size, bake.data);
    },
    setTime(seconds) {
      hazeParams.w = seconds;
    },
    dispose() {
      target?.dispose();
      uniforms.uLightTex.value.dispose();
    },
  };
}
