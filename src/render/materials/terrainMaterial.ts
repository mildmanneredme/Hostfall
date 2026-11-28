import { type DataTexture, ShaderMaterial, Vector2, Vector3 } from 'three';

/** Direction towards the sun, shared by every lit material so shading agrees. */
export const SUN_DIRECTION = new Vector3(-0.6, 0.55, 0.45).normalize();

const vertexShader = /* glsl */ `
uniform sampler2D uHeight;
uniform vec2 uSamples;   // samples per side as (n, n)
uniform float uCellSize; // metres between samples
uniform float uMapSize;  // metres

varying vec3 vWorld;
varying vec3 vNormal;

// Height in metres at a world position; the texture holds one sample per texel
// centre, so map x in [0, uMapSize] onto texel centres.
float heightAt(vec2 xz) {
  vec2 t = clamp(xz / uMapSize, 0.0, 1.0) * (uSamples - 1.0) + 0.5;
  return texture2D(uHeight, t / uSamples).r;
}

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

uniform vec3 uSun;
uniform float uMapSize;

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

  float diffuse = max(dot(n, normalize(uSun)), 0.0);
  vec3 colour = albedo * (0.30 + 0.95 * diffuse);
  gl_FragColor = vec4(colour, 1.0);
}
`;

export interface TerrainMaterialOptions {
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
}

/** Terrain surface: vertex height from the heightmap texture, procedural splat shading. */
export function createTerrainMaterial(options: TerrainMaterialOptions): ShaderMaterial {
  const mapSize = (options.samples - 1) * options.cellSize;
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uCellSize: { value: options.cellSize },
      uMapSize: { value: mapSize },
      uSun: { value: SUN_DIRECTION },
    },
  });
}
