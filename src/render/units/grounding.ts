import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector2,
  type DataTexture,
} from 'three';
import type { Look } from '../look/look';
import { HEIGHT_GLSL } from '../materials/heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from '../materials/lightingGlsl';
import { TEAM_COLOURS } from '../materials/unitMaterial';
import { CALM_UNIFORM } from '../motion';

/**
 * Grounding and standards (art doc 1.6, A-T6): one instanced blob shadow quad per drawn soldier
 * (one draw call) and one banner per squad (one draw call, plus a depth twin for the sun
 * shadow pass). Both interpolate between snapshots in the vertex shader with `uAlpha`, and
 * their buffers are written only where the unit buffers are: on a snapshot or a re-cull.
 */
export interface GroundingOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
}

export const heightUniforms = (o: GroundingOptions) => ({
  uHeight: { value: o.heightTexture },
  uSamples: { value: new Vector2(o.samples, o.samples) },
  uMapSize: { value: (o.samples - 1) * o.cellSize },
  uAlpha: { value: 0 },
  uTime: { value: 0 },
  ...o.look.uniforms,
});

// ---------------------------------------------------------------------------------------
// Blob shadows
// ---------------------------------------------------------------------------------------

const blobVertex = /* glsl */ `
${HEIGHT_GLSL}
attribute vec4 aBlob; // prevX, prevZ, currX, currZ
uniform float uAlpha;
uniform vec3 uSun;
varying vec2 vQuad;
varying vec3 vWorld;
void main() {
  vec2 c = mix(aBlob.xy, aBlob.zw, uAlpha);
  vec2 sunXz = uSun.xz;
  float run = max(length(sunXz), 1e-3);
  vec2 away = -sunXz / run;                   // shadows fall away from the sun
  float len = clamp(1.7 * run / max(uSun.y, 0.05), 0.7, 3.2); // soldier height over tan(elevation)
  vec2 side = vec2(-away.y, away.x);
  vec2 p = c + away * (len * 0.5 + position.y * (len * 0.5 + 0.25)) + side * (position.x * 0.42);
  vWorld = vec3(p.x, heightAt(p) + 0.06, p.y);
  vQuad = position.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const blobFragment = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
varying vec2 vQuad;
varying vec3 vWorld;
void main() {
  float a = smoothstep(1.0, 0.15, dot(vQuad, vQuad)) * 0.5;
  // Already in a baked shadow (cliffs, canopies): no second darkening.
  a *= mix(0.25, 1.0, bakedLight(vWorld.xz).x);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

export interface BlobShadows {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly material: ShaderMaterial;
  /** `capacity * 4` floats: prevX, prevZ, currX, currZ per drawn soldier. */
  readonly data: Float32Array;
  readonly buffer: InstancedInterleavedBuffer;
  dispose(): void;
}

export function createBlobShadows(options: GroundingOptions, capacity: number): BlobShadows {
  const data = new Float32Array(capacity * 4);
  const buffer = new InstancedInterleavedBuffer(data, 4, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geometry.setAttribute('aBlob', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.instanceCount = 0;
  const material = new ShaderMaterial({
    vertexShader: blobVertex,
    fragmentShader: blobFragment,
    uniforms: heightUniforms(options),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  options.look.bind(material);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 2; // after the opaque terrain and soldiers
  mesh.name = 'blob-shadows';
  return {
    mesh,
    material,
    data,
    buffer,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------
// Squad standards
// ---------------------------------------------------------------------------------------

/** Pole height and cloth size in metres. */
const POLE_HEIGHT = 5.2;
const CLOTH_TOP = 5.0;
const CLOTH_BOTTOM = 3.4;
const CLOTH_WIDTH = 1.25;
const CLOTH_SEGMENTS = 5;

/**
 * Banner geometry in metres, pole at the origin: a four-sided tapered pole plus a cloth
 * strip that streams along +x. Attribute `aPart`: x = 0 for the pole, 1 for the cloth;
 * y, z = cloth uv (u along the cloth from the pole, v from the top).
 */
export function createStandardGeometry(): { geometry: BufferGeometry; triangles: number } {
  const positions: number[] = [];
  const parts: number[] = [];
  const indices: number[] = [];
  const addVertex = (x: number, y: number, z: number, part: number, u: number, v: number) => {
    positions.push(x, y, z);
    parts.push(part, u, v);
    return positions.length / 3 - 1;
  };
  // Pole: a square tube, bottom and top rings, then side quads.
  const r0 = 0.07;
  const r1 = 0.04;
  const ring = (y: number, r: number): number[] => [
    addVertex(-r, y, -r, 0, 0, 0),
    addVertex(r, y, -r, 0, 0, 0),
    addVertex(r, y, r, 0, 0, 0),
    addVertex(-r, y, r, 0, 0, 0),
  ];
  const bottom = ring(0, r0);
  const top = ring(POLE_HEIGHT, r1);
  for (let k = 0; k < 4; k++) {
    const a = bottom[k]!;
    const b = bottom[(k + 1) % 4]!;
    const c = top[(k + 1) % 4]!;
    const d = top[k]!;
    indices.push(a, b, c, a, c, d);
  }
  // Cloth: segments along x, two rows of vertices (top and bottom edge).
  const cloth: number[] = [];
  for (let s = 0; s <= CLOTH_SEGMENTS; s++) {
    const u = s / CLOTH_SEGMENTS;
    const x = 0.06 + u * CLOTH_WIDTH;
    // The fly end tapers into a swallow-tail notch.
    const bottomY = CLOTH_BOTTOM + (s === CLOTH_SEGMENTS ? 0.35 : 0);
    cloth.push(addVertex(x, CLOTH_TOP, 0, 1, u, 0), addVertex(x, bottomY, 0, 1, u, 1));
  }
  for (let s = 0; s < CLOTH_SEGMENTS; s++) {
    const a = cloth[s * 2]!;
    const b = cloth[s * 2 + 1]!;
    const c = cloth[s * 2 + 2]!;
    const d = cloth[s * 2 + 3]!;
    indices.push(a, b, c, c, b, d);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aPart', new Float32BufferAttribute(parts, 3));
  geometry.setIndex(indices);
  return { geometry, triangles: indices.length / 3 };
}

const standardVertex = /* glsl */ `
${HEIGHT_GLSL}
attribute vec3 aPart;   // x: 0 pole, 1 cloth; y, z: cloth uv
attribute vec4 aStand;  // prevX, prevZ, currX, currZ
attribute vec4 aMeta;   // owner, health (0 to 1), phase, morale (0 to 1)
uniform float uAlpha;
uniform float uTime;
uniform float uCalm;
uniform vec3 uTeam[8];
#ifndef DEPTH_ONLY
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying vec2 vUv;
varying float vCloth;
varying float vOwner;
varying float vLocalY;
varying vec2 vState;
#endif
void main() {
  vec2 xz = mix(aStand.xy, aStand.zw, uAlpha);
  vec3 local = position;
  float cloth = aPart.x;
  // Streaming cloth: a travelling wave that grows from the pole to the fly, plus a slow billow.
  float u = aPart.y;
  float phase = aMeta.z * 6.2831853;
  float wave = sin(uTime * 3.2 - u * 5.0 + phase) * 0.16 + sin(uTime * 1.7 + phase * 2.0) * 0.07;
  wave *= 1.0 - uCalm;
  local.z += cloth * wave * u;
  local.y -= cloth * (0.18 * u * u + 0.05 * u * sin(uTime * 2.4 + phase) * (1.0 - uCalm));
  vec3 world = vec3(xz.x, heightAt(xz), xz.y) + local;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
#ifndef DEPTH_ONLY
  vWorld = world;
  vNormal = normalize(vec3(-cloth * wave * 0.6, 0.0, 1.0));
  vOwner = aMeta.x;
  vState = vec2(aMeta.y, aMeta.w);
  vLocalY = local.y;
  vColour = uTeam[int(aMeta.x + 0.5)];
  vUv = aPart.yz;
  vCloth = cloth;
#endif
}
`;

const standardFragment = /* glsl */ `
precision highp float;
${LIGHT_GLSL}
${CAMERA_GLSL}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying vec2 vUv;
varying float vCloth;
varying float vOwner;
varying float vLocalY;
varying vec2 vState;

// A per-player sigil in cloth space (u along the cloth, v from the top), returned as a mask.
float sigil(int id, vec2 uv) {
  vec2 p = vec2(uv.x * 2.0 - 0.9, uv.y * 2.0 - 1.0);
  float d = 1.0;
  if (id == 0) d = length(p) - 0.45;                                       // disc
  else if (id == 1) d = abs(abs(p.x) * 0.8 + p.y * 0.8) - 0.18;             // chevron
  else if (id == 2) d = (abs(p.x) + abs(p.y)) - 0.5;                        // diamond
  else if (id == 3) d = min(abs(p.x), abs(p.y)) - 0.12;                     // cross
  else if (id == 4) d = abs(fract(p.y * 1.5) - 0.5) - 0.2;                  // bars
  else if (id == 5) d = max(abs(p.x) * 0.9 + p.y * 0.5, -p.y) - 0.35;       // wedge
  else if (id == 6) d = abs(length(p) - 0.42) - 0.1;                        // ring
  else d = abs(p.x - p.y) - 0.14;                                           // slash
  return 1.0 - smoothstep(0.0, 0.05, d);
}

void main() {
  Surface surface;
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  surface.normal = n;
  surface.metalness = 0.0;
  surface.roughness = 0.85;
  vec3 albedo;
  if (vCloth > 0.5) {
    float mask = sigil(int(mod(vOwner, 8.0) + 0.5), vUv);
    albedo = mix(vColour, vec3(0.78, 0.74, 0.62), mask * 0.9);
    // Hem stripe along the top and bottom edges.
    albedo = mix(albedo, vec3(0.9, 0.78, 0.4), smoothstep(0.09, 0.07, min(vUv.y, 1.0 - vUv.y)) * 0.6);
    // Morale: a wavering squad's colours fade towards grey.
    float grey = dot(albedo, vec3(0.3, 0.59, 0.11));
    albedo = mix(vec3(grey), albedo, mix(0.35, 1.0, clamp(vState.y, 0.0, 1.0)));
    // Health bar along the lower edge of the cloth: a dark track and a fill whose length is the
    // share of the squad still standing, green when healthy through amber to red.
    float inBar = step(0.1, vUv.x) * step(vUv.x, 0.9) * step(0.70, vUv.y) * step(vUv.y, 0.89);
    float health = clamp(vState.x, 0.0, 1.0);
    float fill = step(vUv.x, 0.1 + 0.8 * health);
    vec3 barColour = mix(vec3(0.82, 0.16, 0.12), vec3(0.95, 0.72, 0.15), smoothstep(0.0, 0.5, health));
    barColour = mix(barColour, vec3(0.36, 0.72, 0.28), smoothstep(0.5, 1.0, health));
    albedo = mix(albedo, mix(vec3(0.06, 0.05, 0.05), barColour, fill), inBar * 0.95);
  } else {
    albedo = vec3(0.22, 0.15, 0.1);
  }
  surface.albedo = albedo;
  vec2 baked = bakedLight(vWorld.xz);
  surface.ao = mix(0.55, 1.0, clamp(vLocalY / 1.2, 0.0, 1.0)) * mix(0.8, 1.0, baked.y);
  surface.sunVis = mix(1.0, baked.x, 0.85) * shadowVis(vWorld, n);
  surface.emissive = vec3(0.0);
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

export interface Standards {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly caster: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly material: ShaderMaterial;
  /** Per squad: prevX, prevZ, currX, currZ, then owner, spare, phase, spare (8 floats). */
  readonly data: Float32Array;
  readonly buffer: InstancedInterleavedBuffer;
  readonly triangles: number;
  dispose(): void;
}

export const STANDARD_FLOATS = 8;

export function createStandards(options: GroundingOptions, capacity: number): Standards {
  const { geometry: base, triangles } = createStandardGeometry();
  const data = new Float32Array(capacity * STANDARD_FLOATS);
  const buffer = new InstancedInterleavedBuffer(data, STANDARD_FLOATS, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('aPart', base.getAttribute('aPart'));
  geometry.setAttribute('aStand', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aMeta', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.instanceCount = 0;
  const material = new ShaderMaterial({
    vertexShader: standardVertex,
    fragmentShader: standardFragment,
    uniforms: { ...heightUniforms(options), uTeam: { value: TEAM_COLOURS }, uCalm: CALM_UNIFORM },
    side: DoubleSide,
  });
  options.look.bind(material);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.name = 'standards';
  // Depth-only twin for the sun shadow pass: same geometry (instance counts follow) and uniforms.
  const depthMaterial = new ShaderMaterial({
    vertexShader: standardVertex,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    uniforms: material.uniforms,
    defines: { DEPTH_ONLY: '' },
    colorWrite: false,
    side: DoubleSide,
  });
  const caster = new Mesh(geometry, depthMaterial);
  caster.frustumCulled = false;
  caster.visible = false;
  return {
    mesh,
    caster,
    material,
    data,
    buffer,
    triangles,
    dispose() {
      geometry.dispose();
      base.dispose();
      material.dispose();
      depthMaterial.dispose();
    },
  };
}
