import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  ShaderMaterial,
} from 'three';
import { HEIGHT_GLSL } from '../materials/heightSampling';
import { CALM_UNIFORM } from '../motion';
import { heightUniforms, type GroundingOptions } from './grounding';

/**
 * Selection rings (M4-T3): one instanced ring on the ground per selected squad, a single draw
 * call and nothing at all while the selection is empty. Rings interpolate between snapshots like
 * the units do, never shrink below a finger-sized radius on screen, and are drawn on layer 1
 * after the post pass so they stay crisp at every zoom, including the Strategic icon map.
 */

/** What the rings need to know about the selection: structural, so render imports no input. */
export interface RingSource {
  readonly count: number;
  /** Squad id of the i-th ring. */
  id(i: number): number;
  /** Centre on the ground and radius in metres. */
  x(i: number): number;
  z(i: number): number;
  radius(i: number): number;
}

const MAX_RINGS = 1024;
const FLOATS = 5; // prevX, prevZ, curX, curZ, radius

/** A ring is never smaller than this many CSS px across the radius. */
export const MIN_RING_RADIUS_PX = 18;

const vertex = /* glsl */ `
${HEIGHT_GLSL}
attribute vec4 aRing; // prevX, prevZ, currX, currZ
attribute float aRadius;
uniform float uAlpha;
uniform float uPixelsPerMetre;
uniform float uMinRadiusPx;
varying vec2 vQuad;
void main() {
  vec2 c = mix(aRing.xy, aRing.zw, uAlpha);
  float r = max(aRadius, uMinRadiusPx / max(uPixelsPerMetre, 1e-3)) * 1.12;
  vec2 p = c + position.xy * r;
  vQuad = position.xy;
  vec3 world = vec3(p.x, heightAt(p) + 0.15, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragment = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uCalm;
varying vec2 vQuad;
void main() {
  float d = length(vQuad);
  // A thin band with a soft edge, broken into slowly turning dashes so it reads as selection.
  float band = smoothstep(0.80, 0.86, d) * (1.0 - smoothstep(0.96, 1.0, d));
  float ang = atan(vQuad.y, vQuad.x) + uTime * 0.6 * (1.0 - uCalm);
  float dash = 0.55 + 0.45 * step(0.0, sin(ang * 12.0));
  float a = band * dash;
  if (a < 0.02) discard;
  gl_FragColor = vec4(1.0, 0.86, 0.35, a);
}
`;

export interface SelectionRings {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Rewrites the instance data. Call when the selection changes and on each snapshot. */
  update(source: RingSource): void;
  setFrame(alpha: number, seconds: number): void;
  setPixelsPerMetre(ppm: number): void;
  /** Rings currently drawn. */
  readonly count: number;
  dispose(): void;
}

export function createSelectionRings(options: GroundingOptions): SelectionRings {
  const data = new Float32Array(MAX_RINGS * FLOATS);
  const buffer = new InstancedInterleavedBuffer(data, FLOATS, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geometry.setAttribute('aRing', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aRadius', new InterleavedBufferAttribute(buffer, 1, 4));
  geometry.instanceCount = 0;
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      ...heightUniforms(options),
      uCalm: CALM_UNIFORM,
      uPixelsPerMetre: { value: 10 },
      uMinRadiusPx: { value: MIN_RING_RADIUS_PX },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    // The quad lies in XY and is mapped onto the ground (XZ) in the shader, which flips its
    // winding to face down; draw both sides so the camera above sees it.
    side: DoubleSide,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 11; // after terrain, units and the L3 icons
  mesh.layers.set(1);
  mesh.name = 'selection-rings';

  // Where each squad's ring was drawn last, so a moving squad's ring glides to its new centre.
  const lastX = new Float32Array(MAX_RINGS);
  const lastZ = new Float32Array(MAX_RINGS);
  const lastSeen = new Uint8Array(MAX_RINGS);
  let count = 0;

  return {
    mesh,
    update(source) {
      const n = Math.min(source.count, MAX_RINGS);
      const wasSeen = lastSeen.slice();
      lastSeen.fill(0);
      for (let i = 0; i < n; i++) {
        const id = source.id(i) & (MAX_RINGS - 1);
        const x = source.x(i);
        const z = source.z(i);
        const o = i * FLOATS;
        data[o] = wasSeen[id] === 1 ? lastX[id]! : x;
        data[o + 1] = wasSeen[id] === 1 ? lastZ[id]! : z;
        data[o + 2] = x;
        data[o + 3] = z;
        data[o + 4] = source.radius(i);
        lastX[id] = x;
        lastZ[id] = z;
        lastSeen[id] = 1;
      }
      count = n;
      geometry.instanceCount = n;
      mesh.visible = n > 0;
      buffer.needsUpdate = true;
    },
    setFrame(alpha, seconds) {
      material.uniforms['uAlpha']!.value = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
      material.uniforms['uTime']!.value = seconds;
    },
    setPixelsPerMetre(ppm) {
      material.uniforms['uPixelsPerMetre']!.value = ppm;
    },
    get count() {
      return count;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
