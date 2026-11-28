import { Color, type DataTexture, ShaderMaterial, Vector2, Vector3 } from 'three';
import type { Look } from '../look/look';
import { ANIM_GLSL, clipUniform } from './animationGlsl';
import { HEIGHT_GLSL } from './heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from './lightingGlsl';

/** Converts an authored sRGB colour to the linear values the shaders work in. */
export function linearColour(srgb: Vector3): Vector3 {
  const c = new Color(srgb.x, srgb.y, srgb.z).convertSRGBToLinear();
  return new Vector3(c.r, c.g, c.b);
}

const TEAM_SRGB: readonly Vector3[] = [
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
 * Per-instance data, 12 floats: aPos (prevX, prevZ, currX, currZ), aMeta (prevHeading,
 * currHeading in brads, owner, animSeed) and aAnim (clip id, time the clip started).
 * Instance buffers are written once per snapshot; the shader interpolates position with
 * `uAlpha` and picks the animation frame from `uTime`, so the CPU does nothing per soldier
 * per frame.
 */
const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
${ANIM_GLSL}
attribute vec4 aPos;
attribute vec4 aMeta;
attribute vec4 aAnim;

uniform float uAlpha;
uniform highp sampler2D uVat;
uniform vec3 uTeam[8];
uniform vec3 uBase;

#ifndef DEPTH_ONLY
varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vLocalY;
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
  // Team colour on the upper body, unit base colour below, so the team reads from above.
  vAlbedo = mix(uBase, team, smoothstep(0.55, 0.95, local.y));
  vNormal = nrm;
  vWorld = world;
  vLocalY = local.y;
#endif
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${CAMERA_GLSL}
uniform vec2 uSurface; // roughness, metalness (per-vertex material classes arrive with A-T5)
varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vLocalY;
void main() {
  Surface surface;
  surface.albedo = vAlbedo;
  surface.normal = normalize(vNormal);
  surface.roughness = uSurface.x;
  surface.metalness = uSurface.y;
  // Feet darker: a cheap stand-in for baked ambient occlusion until the light bake lands.
  vec2 baked = bakedLight(vWorld.xz);
  surface.ao = mix(0.55, 1.0, clamp(vLocalY / 1.2, 0.0, 1.0)) * mix(0.7, 1.0, baked.y);
  surface.sunVis = mix(1.0, baked.x, 0.85) * shadowVis(vWorld, surface.normal);
  surface.emissive = vec3(0.0);
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface UnitMaterialOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  /** Authored sRGB base colour; converted to linear here. */
  readonly baseColour: Vector3;
  /** Perceptual roughness and metalness until per-vertex material classes arrive (A-T5). */
  readonly surface?: Vector2;
  /** Vertex animation texture and clip table from the unit asset. */
  readonly vat: DataTexture;
  readonly clips: Float32Array;
  /** Frames per animation update: 2 for L1's half frame rate (performance doc section 3). */
  readonly frameStep?: number;
}

/**
 * Depth-only twin of a unit material for the sun shadow pass: the same vertex shader (so the
 * vertex animation lines up exactly) without the varyings, and the *same uniform objects*, so
 * `uAlpha` and `uTime` need no second write. Draws no colour.
 */
export function createUnitDepthMaterial(source: ShaderMaterial): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    uniforms: source.uniforms,
    defines: { DEPTH_ONLY: '' },
    colorWrite: false,
  });
}

/** Instanced soldier material. `uniforms.uAlpha.value` is the only per-frame input. */
export function createUnitMaterial(options: UnitMaterialOptions): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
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
      uBase: { value: linearColour(options.baseColour) },
      uSurface: { value: options.surface ?? new Vector2(0.55, 0) },
      ...options.look.uniforms,
    },
  });
  options.look.bind(material);
  return material;
}
