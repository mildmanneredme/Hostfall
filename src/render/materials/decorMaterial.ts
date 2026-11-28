import { type DataTexture, ShaderMaterial, Vector2 } from 'three';
import type { Look } from '../look/look';
import { HEIGHT_GLSL } from './heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from './lightingGlsl';

/**
 * Scenery material (trees and rocks). One instanced draw per kind: `aPlace` is (x, z, scale,
 * rotation); the shader stands the model on the terrain, sways the crown with the look's
 * clock (so `time=` freezes it), and lights it through the shared chunk with the baked
 * light and the sun shadow map as receivers.
 */
const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
attribute vec4 aPlace;
attribute vec3 color;
attribute float aWind;
uniform vec4 uHazeParams;
uniform float uSway; // metres of crown sway at scale 1, 0 for rocks

varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vHeightFrac;

vec3 srgbToLinearV(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

void main() {
  float s = aPlace.z;
  float c = cos(aPlace.w);
  float sn = sin(aPlace.w);
  vec3 local = position * s;
  vec3 rotated = vec3(c * local.x - sn * local.z, local.y, sn * local.x + c * local.z);
  vec3 nrm = vec3(c * normal.x - sn * normal.z, normal.y, sn * normal.x + c * normal.z);

  vec2 xz = aPlace.xy;
  float t = uHazeParams.w;
  // Two incommensurate waves per tree, phase from position; weight grows with height squared.
  float phase = xz.x * 0.37 + xz.y * 0.29;
  float gust = sin(t * 1.4 + phase) * 0.7 + sin(t * 2.3 + phase * 1.7) * 0.3;
  float sway = uSway * aWind * aWind * s * gust;
  rotated.x += sway;
  rotated.z += sway * 0.6;

  // Sink the foot a little so trees on slopes do not float.
  vec3 world = vec3(xz.x, heightAt(xz) - 0.15, xz.y) + rotated;
  vAlbedo = srgbToLinearV(color);
  vNormal = nrm;
  vWorld = world;
  vHeightFrac = aWind;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${CAMERA_GLSL}
uniform vec2 uSurface;
varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vHeightFrac;
void main() {
  Surface surface;
  surface.albedo = vAlbedo;
  vec3 n = normalize(vNormal);
  // Back faces of the open cones: flip so the inside is lit like the outside.
  if (!gl_FrontFacing) n = -n;
  surface.normal = n;
  surface.roughness = uSurface.x;
  surface.metalness = 0.0;
  vec2 baked = bakedLight(vWorld.xz);
  // The foot is shaded by the crown above it; the crown sees the sky.
  surface.ao = mix(0.35, 1.0, smoothstep(0.0, 0.55, vHeightFrac)) * mix(0.75, 1.0, baked.y);
  surface.sunVis = mix(1.0, baked.x, 0.5) * shadowVis(vWorld, n);
  surface.emissive = vec3(0.0);
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface DecorMaterialOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  readonly roughness: number;
  /** Crown sway in metres at scale 1 (0 for rocks). */
  readonly sway: number;
}

export function createDecorMaterial(options: DecorMaterialOptions): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uSurface: { value: new Vector2(options.roughness, 0) },
      uSway: { value: options.sway },
      ...options.look.uniforms,
    },
  });
  options.look.bind(material);
  return material;
}
