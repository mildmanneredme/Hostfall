import { type DataTexture, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';
import { HEIGHT_GLSL } from './heightSampling';
import { SUN_DIRECTION } from './terrainMaterial';

/** Team colours by owner index (placeholder palette; owner 0 is the local player). */
export const TEAM_COLOURS: readonly Vector3[] = [
  new Vector3(0.25, 0.55, 0.95),
  new Vector3(0.9, 0.3, 0.25),
  new Vector3(0.95, 0.8, 0.25),
  new Vector3(0.55, 0.35, 0.85),
  new Vector3(0.3, 0.8, 0.5),
  new Vector3(0.95, 0.55, 0.2),
  new Vector3(0.85, 0.85, 0.85),
  new Vector3(0.3, 0.3, 0.35),
];

/**
 * Per-instance data, 12 floats: aPos (prevX, prevZ, currX, currZ), aMeta (prevHeading,
 * currHeading in brads, owner, animSeed) and aAnim (clip id, time the clip started).
 * Instance buffers are written once per snapshot; the shader interpolates position with
 * `uAlpha` and picks the animation frame from `uTime`, so the CPU does nothing per soldier
 * per frame.
 */
const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
attribute vec4 aPos;
attribute vec4 aMeta;
attribute vec4 aAnim;

uniform float uAlpha;
uniform float uTime;
uniform highp sampler2D uVat;
uniform vec4 uClips[4]; // per clip: first frame, frame count, fps, loop
uniform vec3 uTeam[8];
uniform vec3 uBase;
uniform vec3 uSun;

varying vec3 vColour;

void main() {
  vec2 xz = mix(aPos.xy, aPos.zw, uAlpha);

  // Shortest-way heading interpolation in brads (65,536 per turn).
  float d = mod(aMeta.y - aMeta.x + 32768.0, 65536.0) - 32768.0;
  float a = (aMeta.x + d * uAlpha) * (6.28318530718 / 65536.0);
  float c = cos(a);
  float s = sin(a);

  // Animation: pick the frame for this clip, then read the baked vertex position.
  vec4 clip = uClips[int(clamp(aAnim.x + 0.5, 0.0, 3.0))];
  float elapsed = max(uTime - aAnim.y, 0.0) * clip.z;
  float frame = clip.w > 0.5
      ? mod(floor(elapsed + aMeta.w * clip.y / 256.0), clip.y)
      : min(floor(elapsed), clip.y - 1.0);
  vec3 local = texelFetch(uVat, ivec2(gl_VertexID, int(clip.x + frame)), 0).xyz;

  // Rotate about y; heading 0 faces -z (north), brads increase clockwise seen from above,
  // so heading 90 degrees faces +x (east).
  vec3 rotated = vec3(c * local.x - s * local.z, local.y, s * local.x + c * local.z);
  vec3 nrm = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);

  vec3 world = vec3(xz.x, heightAt(xz), xz.y) + rotated;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

  int owner = int(aMeta.z + 0.5);
  vec3 team = uTeam[owner];
  // Team colour on the upper body, unit base colour below, so the team reads from above.
  vec3 albedo = mix(uBase, team, smoothstep(0.55, 0.95, local.y));
  float diffuse = max(dot(normalize(nrm), normalize(uSun)), 0.0);
  vColour = albedo * (0.4 + 0.9 * diffuse);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
varying vec3 vColour;
void main() {
  gl_FragColor = vec4(vColour, 1.0);
}
`;

export interface UnitMaterialOptions {
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  readonly baseColour: Vector3;
  /** Vertex animation texture and clip table from the unit asset. */
  readonly vat: DataTexture;
  readonly clips: Float32Array;
}

/** Instanced soldier material. `uniforms.uAlpha.value` is the only per-frame input. */
export function createUnitMaterial(options: UnitMaterialOptions): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
      uVat: { value: options.vat },
      uClips: { value: toVec4s(options.clips) },
      uTeam: { value: TEAM_COLOURS },
      uBase: { value: options.baseColour },
      uSun: { value: SUN_DIRECTION },
    },
  });
}

function toVec4s(table: Float32Array): Vector4[] {
  const out: Vector4[] = [];
  for (let i = 0; i < table.length; i += 4) {
    out.push(new Vector4(table[i], table[i + 1], table[i + 2], table[i + 3]));
  }
  return out;
}
