import { type DataTexture, ShaderMaterial, Vector2 } from 'three';
import type { Look } from '../look/look';
import { HEIGHT_GLSL } from './heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from './lightingGlsl';

const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
uniform float uCellSize; // metres between samples

varying vec3 vWorld;
varying vec3 vNormal;

void main() {
  // The chunk geometry is a flat grid whose vertices already carry world x and z.
  vec2 xz = position.xz;
  float h = heightAt(xz);
  float e = uCellSize;
  float hx = heightAt(xz + vec2(e, 0.0)) - heightAt(xz - vec2(e, 0.0));
  float hz = heightAt(xz + vec2(0.0, e)) - heightAt(xz - vec2(0.0, e));
  vNormal = normalize(vec3(-hx, 2.0 * e, -hz));
  vWorld = vec3(xz.x, h, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${CAMERA_GLSL}
uniform float uMapSize;
uniform sampler2D uMask;
uniform float uMaskCells; // 0 when the map has no feature mask

varying vec3 vWorld;
varying vec3 vNormal;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 n = normalize(vNormal);
  float slope = 1.0 - n.y;
  float n1 = fbm(vWorld.xz * 0.045);
  float n2 = fbm(vWorld.xz * 0.6 + 11.0);

  // Splat weights from height, slope and noise: muted palette so units read on top.
  vec3 grass = mix(vec3(0.29, 0.38, 0.21), vec3(0.34, 0.43, 0.24), n1);
  vec3 dirt  = mix(vec3(0.40, 0.33, 0.24), vec3(0.46, 0.38, 0.28), n2);
  vec3 rock  = mix(vec3(0.43, 0.43, 0.42), vec3(0.52, 0.51, 0.49), n2);

  float wDirt = smoothstep(0.38, 0.62, n1 + (1.0 - smoothstep(1.0, 5.0, vWorld.y)) * 0.35);
  float wRock = smoothstep(0.12, 0.26, slope + (n2 - 0.5) * 0.08);
  vec3 albedo = mix(grass, dirt, wDirt * 0.8);
  albedo = mix(albedo, rock, wRock);

  if (uMaskCells > 0.0) {
    // Feature class per nav cell: 1 rough, 2 blocked, 3 cover. Cells are hard-edged on purpose
    // so the nav grid reads at a glance.
    float cls = floor(texture2D(uMask, vWorld.xz / uMapSize).r * 255.0 + 0.5);
    if (cls > 2.5) albedo = mix(albedo, vec3(0.10, 0.34, 0.14), 0.75);
    else if (cls > 1.5) albedo = mix(albedo, vec3(0.20, 0.16, 0.17), 0.88);
    else if (cls > 0.5) albedo = mix(albedo, vec3(0.72, 0.58, 0.28), 0.8);
  }

  Surface surface;
  surface.albedo = srgbToLinear(albedo);
  surface.normal = n;
  surface.roughness = mix(0.88, 0.97, n2);
  surface.metalness = 0.0;
  vec2 baked = bakedLight(vWorld.xz);
  surface.ao = baked.y;
  surface.sunVis = baked.x;
  surface.emissive = vec3(0.0);
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface TerrainMaterialOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  /** Per-cell feature classes (see createFeatureMask), when the map has them. */
  readonly maskTexture?: DataTexture | undefined;
  readonly maskCells?: number;
}

/** Terrain surface: vertex height from the heightmap texture, procedural splat shading. */
export function createTerrainMaterial(options: TerrainMaterialOptions): ShaderMaterial {
  const mapSize = (options.samples - 1) * options.cellSize;
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uCellSize: { value: options.cellSize },
      uMapSize: { value: mapSize },
      ...options.look.uniforms,
      uMask: { value: options.maskTexture ?? options.heightTexture },
      uMaskCells: { value: options.maskTexture ? (options.maskCells ?? 0) : 0 },
    },
  });
  options.look.bind(material);
  return material;
}
