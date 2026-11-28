import { type DataTexture, ShaderMaterial, type Texture, Vector2 } from 'three';
import type { Look } from '../look/look';
import { CLOUD_SEA_Y } from '../terrain/cloudSea';
import { HEIGHT_GLSL } from './heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from './lightingGlsl';

const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
uniform float uCellSize; // metres between samples
uniform float uSkirtFoot; // world y at the foot of the border cliffs

varying vec3 vWorld;
varying vec3 vNormal;

void main() {
  // The chunk geometry is a flat grid whose vertices already carry world x and z. Border walls
  // reuse it: position.y is 0 at the ground and 1 at the foot, and the normal attribute points outward.
  vec2 xz = position.xz;
  float drop = position.y;
  float h = heightAt(xz);
  float e = uCellSize;
  float hx = heightAt(xz + vec2(e, 0.0)) - heightAt(xz - vec2(e, 0.0));
  float hz = heightAt(xz + vec2(0.0, e)) - heightAt(xz - vec2(0.0, e));
  vNormal = normalize(vec3(-hx, 2.0 * e, -hz));
  vec3 world = vec3(xz.x, h, xz.y);
  if (drop > 0.0 || dot(normal, normal) > 0.5) {
    // A talus that leans out and wavers along the wall, so the edge reads as broken rock.
    float lean = drop * (3.0 + 2.5 * sin(xz.x * 0.21 + xz.y * 0.17 + h * 0.9));
    world = vec3(xz.x + normal.x * lean, mix(h, uSkirtFoot, drop), xz.y + normal.z * lean);
    vNormal = normalize(normal + vec3(0.0, 0.25, 0.0));
  }
  vWorld = world;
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
uniform sampler2D uDetail;
uniform float uContours;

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

// One thin line per interval of height, one pixel wide at every zoom (screen-space derivative).
float contour(float h, float interval) {
  float w = max(fwidth(h), 1e-4);
  float d = abs(fract(h / interval + 0.5) - 0.5) * interval;
  return 1.0 - smoothstep(0.0, w * 1.2, d);
}

void main() {
  vec3 n = normalize(vNormal);
  float slope = 1.0 - n.y;
  vec2 xz = vWorld.xz;
  float n1 = fbm(xz * 0.045);
  float n2 = fbm(xz * 0.6 + 11.0);
  float dry = fbm(xz * 0.021 + 40.0);

  // Layers: meadow (two greens), sun-dried heath, packed earth, slate rock, river silt. Weights
  // from height, slope and two noise scales; muted so soldiers carry the colour.
  vec3 meadow = mix(vec3(0.27, 0.37, 0.20), vec3(0.36, 0.45, 0.25), n1);
  vec3 heath  = mix(vec3(0.52, 0.48, 0.34), vec3(0.60, 0.54, 0.38), n2);
  vec3 earth  = mix(vec3(0.42, 0.34, 0.25), vec3(0.50, 0.40, 0.29), n2);
  vec3 silt   = vec3(0.45, 0.40, 0.31);
  vec3 rock   = mix(vec3(0.40, 0.40, 0.41), vec3(0.54, 0.52, 0.48), n2);

  // Cliff strata: horizontal bands of slightly different slate, wavering with the noise.
  float strata = 0.5 + 0.5 * sin(vWorld.y * 2.6 + n1 * 6.0 + n2 * 1.5);
  rock = mix(rock * 0.82, rock * 1.12, smoothstep(0.25, 0.75, strata));

  float wHeath = smoothstep(0.5, 0.68, dry) * smoothstep(1.5, 6.0, vWorld.y);
  float wEarth = smoothstep(0.42, 0.62, n1 + (1.0 - smoothstep(1.0, 5.0, vWorld.y)) * 0.3);
  float wSilt = (1.0 - smoothstep(0.6, 2.4, vWorld.y)) * (1.0 - smoothstep(0.05, 0.2, slope));
  float wRock = smoothstep(0.12, 0.26, slope + (n2 - 0.5) * 0.08);
  vec3 albedo = mix(meadow, heath, wHeath * 0.85);
  albedo = mix(albedo, earth, wEarth * 0.75);
  albedo = mix(albedo, silt, wSilt);
  albedo = mix(albedo, rock, wRock);

  // Tiling detail: two scales of the same periodic map, offset so the repeats never line up,
  // perturb the normal and the roughness. Rock is bumpier than grass.
  vec4 d1 = texture2D(uDetail, xz * 0.31);
  vec4 d2 = texture2D(uDetail, xz * 0.043 + 0.37);
  vec2 dn = (d1.rg + d2.rg - 1.0);
  float bump = mix(0.55, 1.1, wRock);
  n = normalize(vec3(n.x + dn.x * bump, n.y, n.z + dn.y * bump));
  albedo *= 0.88 + 0.24 * (d1.a * 0.6 + d2.a * 0.4);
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
  surface.roughness = clamp(mix(0.86, 0.95, n2) + (d1.b - 0.5) * 0.2 - wRock * 0.05, 0.5, 1.0);
  surface.metalness = 0.0;
  vec2 baked = bakedLight(vWorld.xz);
  surface.ao = baked.y;
  surface.sunVis = baked.x * shadowVis(vWorld, n);
  surface.emissive = vec3(0.0);
  vec3 lit = shadePbr(surface, cameraDirection(), vWorld);

  // Tactical overlay (off by default): a thin line every 2 m and a stronger one every 10 m,
  // faded on steep faces.
  if (uContours > 0.0) {
    float c = max(0.35 * contour(vWorld.y, 2.0), 0.8 * contour(vWorld.y, 10.0));
    c *= (1.0 - smoothstep(0.35, 0.6, slope)) * uContours;
    lit = mix(lit, lit * 0.35, c);
  }
  gl_FragColor = vec4(lit, 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface TerrainMaterialOptions {
  readonly look: Look;
  /** Tiling detail map (see createDetailTexture); without it the surface has no grain. */
  readonly detail?: Texture;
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
      uSkirtFoot: { value: CLOUD_SEA_Y - 25 },
      uMapSize: { value: mapSize },
      uDetail: { value: options.detail ?? null },
      uContours: { value: 0 },
      ...options.look.uniforms,
      uMask: { value: options.maskTexture ?? options.heightTexture },
      uMaskCells: { value: options.maskTexture ? (options.maskCells ?? 0) : 0 },
    },
  });
  options.look.bind(material);
  return material;
}
