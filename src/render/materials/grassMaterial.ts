import { DoubleSide, type DataTexture, ShaderMaterial, Vector2, Vector4 } from 'three';
import type { Look } from '../look/look';
import { HEIGHT_GLSL } from './heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from './lightingGlsl';

/**
 * Grass clumps (art doc 1.10): one instanced draw, no instance data at all. Instance `i` is
 * cell (i mod N, i / N) of an N by N grid that covers a window around the camera; the shader
 * jitters it, drops it on the terrain, bends it in the wind and thins it on slopes, in rock
 * and at the window edge. `uWindow` is (origin x, origin z, spacing, N). The origin is
 * snapped to whole cells by the caller, so a clump keeps its place while the view pans.
 */
const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
uniform vec4 uWindow;
uniform vec4 uHazeParams;
uniform vec2 uCentre;   // view centre, for the edge fade
uniform float uRadius;  // fade-out radius, metres

varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vTip;

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

vec3 srgbToLinearV(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

void main() {
  float n = uWindow.w;
  float id = float(gl_InstanceID);
  float row = floor(id / n);
  vec2 cell = vec2(id - row * n, row);
  vec2 absCell = cell + floor(uWindow.xy / uWindow.z + 0.5); // integer cell in world space
  vec2 jitter = vec2(hash(absCell), hash(absCell + 17.3));
  vec2 xz = (absCell + jitter) * uWindow.z;

  float h = heightAt(xz);
  float hx = heightAt(xz + vec2(1.0, 0.0)) - heightAt(xz - vec2(1.0, 0.0));
  float hz = heightAt(xz + vec2(0.0, 1.0)) - heightAt(xz - vec2(0.0, 1.0));
  float slope = length(vec2(hx, hz)) * 0.5;
  float inMap = step(0.0, xz.x) * step(xz.x, uHazeParams.z) * step(0.0, xz.y) * step(xz.y, uHazeParams.z);
  float fade = 1.0 - smoothstep(0.7, 1.0, length(xz - uCentre) / uRadius);
  float keep = inMap * fade * (1.0 - smoothstep(0.35, 0.6, slope));
  keep *= 1.0 - smoothstep(26.0, 34.0, h);

  // Per-vertex input: position.x = blade seed in [0, 1), position.y = height fraction, position.z = side (-1 or 1).
  float bladeSeed = position.x;
  float tipFrac = position.y;
  float side = position.z;
  float ang = bladeSeed * 6.2831853 + hash(absCell + 3.7) * 6.2831853;
  vec2 dir = vec2(cos(ang), sin(ang));
  float bladeH = (0.4 + hash(absCell + bladeSeed) * 0.4) * keep;
  float lean = 0.12 + 0.1 * hash(absCell + 9.0 + bladeSeed);
  float t = uHazeParams.w;
  float wind = sin(t * 1.9 + xz.x * 0.45 + xz.y * 0.3) * 0.6 + sin(t * 3.1 + xz.x * 0.9) * 0.25;
  vec2 bend = dir * lean * tipFrac + vec2(wind, wind * 0.5) * 0.22 * tipFrac * tipFrac;
  vec2 across = vec2(-dir.y, dir.x);
  float width = 0.1 * (1.0 - tipFrac * 0.9);
  vec3 world = vec3(xz.x, h, xz.y);
  world.xz += across * side * width + bend * bladeH * 2.0;
  world.y += tipFrac * bladeH;

  float tone = hash(floor(xz * 0.35) + 2.2);
  vec3 base = vec3(0.14, 0.28, 0.08);
  vec3 tip = mix(vec3(0.33, 0.5, 0.14), vec3(0.5, 0.58, 0.2), tone);
  vAlbedo = srgbToLinearV(mix(base, tip, tipFrac));
  vNormal = normalize(vec3(dir.x * 0.5, 1.0, dir.y * 0.5));
  vWorld = world;
  vTip = tipFrac;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${CAMERA_GLSL}
varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vTip;
void main() {
  Surface surface;
  surface.albedo = vAlbedo;
  surface.normal = normalize(vNormal);
  surface.roughness = 0.8;
  surface.metalness = 0.0;
  vec2 baked = bakedLight(vWorld.xz);
  surface.ao = mix(0.6, 1.0, vTip) * mix(0.7, 1.0, baked.y);
  surface.sunVis = baked.x * shadowVis(vWorld, surface.normal);
  surface.emissive = vec3(0.0);
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface GrassMaterialOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
}

export function createGrassMaterial(options: GrassMaterialOptions): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uWindow: { value: new Vector4(0, 0, 1, 1) },
      uCentre: { value: new Vector2() },
      uRadius: { value: 40 },
      ...options.look.uniforms,
    },
    side: DoubleSide,
  });
  options.look.bind(material);
  return material;
}
