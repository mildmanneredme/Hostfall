import {
  Color,
  type DataArrayTexture,
  type DataTexture,
  type Texture,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { Look } from '../look/look';
import { ANIM_GLSL, clipUniform } from './animationGlsl';
import { HEIGHT_GLSL } from './heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from './lightingGlsl';

/** Converts an authored sRGB colour to the linear values the shaders work in. */
export function linearColour(srgb: Vector3): Vector3 {
  const c = new Color(srgb.x, srgb.y, srgb.z).convertSRGBToLinear();
  return new Vector3(c.r, c.g, c.b);
}

export const TEAM_SRGB: readonly Vector3[] = [
  new Vector3(0.25, 0.55, 0.95),
  new Vector3(0.9, 0.3, 0.25),
  new Vector3(0.95, 0.8, 0.25),
  new Vector3(0.55, 0.35, 0.85),
  new Vector3(0.3, 0.8, 0.5),
  new Vector3(0.95, 0.55, 0.2),
  new Vector3(0.85, 0.85, 0.85),
  new Vector3(0.3, 0.3, 0.35),
];

/** Team colours by owner index, linear (placeholder palette; owner 0 is the local player). */
export const TEAM_COLOURS: readonly Vector3[] = TEAM_SRGB.map(linearColour);

/**
 * Per-vertex material shared by the unit shader and the impostor bake. `classSurface` maps the
 * class (0 cloth, 1 metal, 2 glaze, 3 glow) to roughness, metalness and an emissive factor;
 * `unitAlbedo` mixes the authored colour towards the owner's team colour by the mask (the
 * authored colour of a team part only carries shading), with a small per-soldier tint jitter.
 */
export const UNIT_SURFACE_GLSL = /* glsl */ `
void classSurface(float cls, out float roughness, out float metalness, out float glow) {
  glow = 0.0;
  if (cls < 0.5) { roughness = 0.85; metalness = 0.0; }
  else if (cls < 1.5) { roughness = 0.34; metalness = 0.9; }
  else if (cls < 2.5) { roughness = 0.2; metalness = 0.0; }
  else { roughness = 0.5; metalness = 0.0; glow = 1.4; }
}
vec3 unitSrgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 unitAlbedo(vec3 srgb, float mask, vec3 team, float seed) {
  vec3 base = unitSrgbToLinear(srgb);
  float luma = dot(base, vec3(0.3333));
  vec3 tinted = team * (luma * 2.4);
  float h = fract(sin(seed * 12.9898 + 4.1414) * 43758.5453);
  float j = 1.0 + (h - 0.5) * 0.12;
  return mix(base, tinted, mask) * j;
}
`;

/**
 * Per-instance data, 12 floats: aPos (prevX, prevZ, currX, currZ), aMeta (prevHeading,
 * currHeading in brads, owner, animSeed) and aAnim (clip id, time the clip started).
 * Instance buffers are written once per snapshot; the shader interpolates position with
 * `uAlpha` and picks the animation frame from `uTime`, so the CPU does nothing per soldier
 * per frame.
 */
function vertexSource(detail: boolean, bake = false): string {
  return /* glsl */ `
${HEIGHT_GLSL}
${ANIM_GLSL}
${UNIT_SURFACE_GLSL}
attribute vec4 aPos;
attribute vec4 aMeta;
attribute vec4 aAnim;
attribute vec3 aColour; // authored sRGB, converted below
attribute vec2 aSurf;   // team mask, material class
${detail ? 'attribute vec3 aDetail; // detail tile u, v and atlas layer (negative: none)' : ''}

uniform float uAlpha;
uniform highp sampler2D uVat;
uniform vec3 uTeam[8];

#ifndef DEPTH_ONLY
varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vLocalY;
varying float vClass;
${detail ? 'varying vec3 vDetail;' : ''}
${bake ? 'varying float vMask;' : ''}
#endif

void main() {
  vec2 xz = mix(aPos.xy, aPos.zw, uAlpha);

  // Shortest-way heading interpolation in brads (65,536 per turn).
  float d = mod(aMeta.y - aMeta.x + 32768.0, 65536.0) - 32768.0;
  float a = (aMeta.x + d * uAlpha) * (6.28318530718 / 65536.0);
  float c = cos(a);
  float s = sin(a);

  // Animation: pick the frame for this clip, then read the baked vertex position.
  vec4 clip = clipOf(aAnim.x);
  float frame = clipFrame(clip, aAnim.y, aMeta.w);
  int row = 2 * int(clip.x + frame);
  vec3 local = texelFetch(uVat, ivec2(gl_VertexID, row), 0).xyz;
  vec3 animNormal = texelFetch(uVat, ivec2(gl_VertexID, row + 1), 0).xyz;

  // Rotate about y; heading 0 faces -z (north), brads increase clockwise seen from above,
  // so heading 90 degrees faces +x (east).
  vec3 rotated = vec3(c * local.x - s * local.z, local.y, s * local.x + c * local.z);
  vec3 nrm = vec3(c * animNormal.x - s * animNormal.z, animNormal.y, s * animNormal.x + c * animNormal.z);

  vec3 world = vec3(xz.x, heightAt(xz), xz.y) + rotated;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

#ifndef DEPTH_ONLY
  int owner = int(aMeta.z + 0.5);
  vec3 team = uTeam[owner];
  vAlbedo = unitAlbedo(aColour, aSurf.x, team, aMeta.w);
  vClass = aSurf.y;
  vNormal = nrm;
  vWorld = world;
  vLocalY = local.y;
${detail ? '  vDetail = aDetail;' : ''}
${bake ? '  vMask = aSurf.x;' : ''}
#endif
}
`;
}

function fragmentSource(detail: boolean, bake = false): string {
  return /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${UNIT_SURFACE_GLSL}
${CAMERA_GLSL}
varying float vClass;
varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vLocalY;
${
  bake
    ? `precision highp sampler2D;
uniform sampler2D uBakeN;
uniform sampler2D uBakeC;
varying vec3 vDetail;
varying float vMask;
// Baked normal (xy in tangent space), ambient occlusion in blue. The frame is the UV derivative
// tangent made perpendicular to the normal, matching tools/warden-bake/bake.mjs.
vec3 bakedNormal(vec3 n, vec2 nxy) {
  vec3 dp1 = dFdx(vWorld);
  vec3 dp2 = dFdy(vWorld);
  vec2 duv1 = dFdx(vDetail.xy);
  vec2 duv2 = dFdy(vDetail.xy);
  vec3 dp2perp = cross(dp2, n);
  vec3 dp1perp = cross(n, dp1);
  vec3 t = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 b = dp2perp * duv1.y + dp1perp * duv2.y;
  t = normalize(t - n * dot(n, t));
  vec3 bo = cross(n, t);
  bo *= (dot(bo, b) < 0.0) ? -1.0 : 1.0;
  return normalize(t * nxy.x + bo * nxy.y + n * sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
}
`
    : ''
}
${
  detail && !bake
    ? `precision highp sampler2DArray;
uniform sampler2DArray uDetail;
varying vec3 vDetail;
// Detail layer sampled once: normal xy, ambient occlusion, albedo multiplier. The normal is
// perturbed in a cotangent frame built from screen-space derivatives (no tangent attribute).
vec3 detailNormal(vec3 n, vec2 nxy) {
  vec3 dp1 = dFdx(vWorld);
  vec3 dp2 = dFdy(vWorld);
  vec2 duv1 = dFdx(vDetail.xy);
  vec2 duv2 = dFdy(vDetail.xy);
  vec3 dp2perp = cross(dp2, n);
  vec3 dp1perp = cross(n, dp1);
  vec3 t = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 b = dp2perp * duv1.y + dp1perp * duv2.y;
  float inv = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-12));
  return normalize(mat3(t * inv, b * inv, n) * vec3(nxy, sqrt(max(0.0, 1.0 - dot(nxy, nxy)))));
}
`
    : ''
}
void main() {
  Surface surface;
  surface.albedo = vAlbedo;
  surface.normal = normalize(vNormal);
  float detailAo = 1.0;
${
  bake
    ? `  {
    vec4 bn = texture(uBakeN, vDetail.xy);
    vec3 bc = texture(uBakeC, vDetail.xy).rgb;
    surface.normal = bakedNormal(surface.normal, bn.rg * 2.0 - 1.0);
    // Team parts keep the team-mask colour; everything else takes the baked colour.
    surface.albedo = mix(bc, vAlbedo, smoothstep(0.0, 0.5, vMask));
    detailAo = bn.b;
  }
`
    : ''
}
${
  detail && !bake
    ? `  {
    vec4 dt = texture(uDetail, vec3(vDetail.xy, max(floor(vDetail.z + 0.5), 0.0)));
    float has = step(-0.5, vDetail.z);
    surface.normal = detailNormal(surface.normal, (dt.rg * 2.0 - 1.0) * has);
    surface.albedo *= mix(1.0, 0.6 + 0.8 * dt.a, has);
    detailAo = mix(1.0, dt.b, has);
  }
`
    : ''
}
  float glow;
  classSurface(vClass, surface.roughness, surface.metalness, glow);
  // Feet darker: a cheap stand-in for baked ambient occlusion until the light bake lands.
  vec2 baked = bakedLight(vWorld.xz);
  surface.ao = mix(0.55, 1.0, clamp(vLocalY / 1.2, 0.0, 1.0)) * mix(0.7, 1.0, baked.y) * detailAo;
  surface.sunVis = mix(1.0, baked.x, 0.85) * shadowVis(vWorld, surface.normal);
  surface.emissive = vAlbedo * glow;
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;
}

export interface UnitMaterialOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  /** Vertex animation texture and clip table from the unit asset. */
  readonly vat: DataTexture;
  readonly clips: Float32Array;
  /** Frames per animation update: 2 for L1's half frame rate (performance doc section 3). */
  readonly frameStep?: number;
  /** Detail atlas (see `detail.ts`); only L0 meshes with detail UVs pass one. */
  readonly detail?: DataArrayTexture;
  /**
   * Baked maps for a uniquely unwrapped mesh (`tools/warden-bake`): normal in red and green with
   * ambient occlusion in blue, and albedo (sRGB). Needs `aDetail` UVs; replaces `detail`.
   */
  readonly bake?: { readonly normalAo: Texture; readonly albedo: Texture };
}

/**
 * Depth-only twin of a unit material for the sun shadow pass: the same vertex shader (so the
 * vertex animation lines up exactly) without the varyings, and the *same uniform objects*, so
 * `uAlpha` and `uTime` need no second write. Draws no colour.
 */
export function createUnitDepthMaterial(
  source: ShaderMaterial,
  overrides: { frameStep?: number; vat?: DataTexture } = {},
): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: vertexSource(false),
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    // Only the frame step and the animation texture may differ from the source; every other
    // uniform is the same object.
    uniforms:
      overrides.frameStep === undefined && overrides.vat === undefined
        ? source.uniforms
        : {
            ...source.uniforms,
            ...(overrides.frameStep === undefined
              ? {}
              : { uFrameStep: { value: overrides.frameStep } }),
            ...(overrides.vat === undefined ? {} : { uVat: { value: overrides.vat } }),
          },
    defines: { DEPTH_ONLY: '' },
    colorWrite: false,
  });
}

/** Instanced soldier material. `uniforms.uAlpha.value` is the only per-frame input. */
export function createUnitMaterial(options: UnitMaterialOptions): ShaderMaterial {
  // The look shares one `defines` object across lit materials, so detail is a separate shader
  // source rather than a define.
  const bake = options.bake !== undefined;
  const detail = options.detail !== undefined || bake;
  const material = new ShaderMaterial({
    vertexShader: vertexSource(detail, bake),
    fragmentShader: fragmentSource(detail, bake),
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
      uVat: { value: options.vat },
      uClips: { value: clipUniform(options.clips) },
      uFrameStep: { value: options.frameStep ?? 1 },
      uTeam: { value: TEAM_COLOURS },
      ...(options.detail && !bake ? { uDetail: { value: options.detail } } : {}),
      ...(options.bake
        ? { uBakeN: { value: options.bake.normalAo }, uBakeC: { value: options.bake.albedo } }
        : {}),
      ...options.look.uniforms,
    },
  });
  options.look.bind(material);
  return material;
}
