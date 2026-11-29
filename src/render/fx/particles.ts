import {
  BufferAttribute,
  type DataTexture,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector2,
} from 'three';
import type { Look } from '../look/look';
import { HEIGHT_GLSL } from '../materials/heightSampling';
import { LOOK_OUTPUT_GLSL } from '../materials/lightingGlsl';
import { CALM_UNIFORM } from '../motion';

/**
 * Pooled instanced particles (art doc 1.8 and 4): one fixed ring of quads, one draw call for
 * every kind. The CPU writes a particle once, when it is emitted; the vertex shader then
 * works out where it is from its age (`uTime` is the stage clock, so a frozen `time=` freezes
 * the effects too), so a live particle costs no CPU per frame. The pool is allocated once at
 * {@link MAX_PARTICLES}; a quality preset only chooses how much of the ring is live
 * (`setBudget`), and the oldest particle is overwritten when it is full.
 */
export const PARTICLE_KINDS = ['mote', 'dust', 'spore', 'ember', 'spark', 'puff'] as const;
export type ParticleKind = (typeof PARTICLE_KINDS)[number];
export const PARTICLE_KIND_ID: Readonly<Record<ParticleKind, number>> = {
  mote: 0,
  dust: 1,
  spore: 2,
  ember: 3,
  spark: 4,
  puff: 5,
};

/** The largest budget of any preset (art doc section 4). */
export const MAX_PARTICLES = 4000;
/** Floats per particle: aA (x, z, height above ground, birth), aB (vx, vh, vz, life), aC (size, kind, seed, 0). */
const FLOATS = 12;

const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
uniform float uTime;
uniform float uCalm;

varying vec2 vQuad;
varying vec4 vColour;

// Per kind: base colour (linear, may exceed 1 for glow), opacity, vertical acceleration, growth.
const vec3 COLOURS[6] = vec3[6](
  vec3(1.0, 0.95, 0.75),   // mote: warm sunlit pollen
  vec3(0.7, 0.58, 0.42),   // dust: dry earth, lit
  vec3(0.35, 1.1, 0.7),    // spore: cold green glow
  vec3(3.2, 1.1, 0.25),    // ember: emissive
  vec3(4.0, 3.0, 1.4),     // spark: a hit's brief white-gold flash
  vec3(0.62, 0.56, 0.48)   // puff: the dust a falling soldier throws up
);
const float OPACITY[6] = float[6](0.7, 0.55, 0.85, 1.0, 1.0, 0.38);
const float LIFT[6] = float[6](0.0, -0.25, 0.1, 0.9, -9.0, 0.3);
const float GROWTH[6] = float[6](0.0, 1.8, 0.2, -0.5, -0.7, 1.5);

void main() {
  float age = uTime - aA.w;
  float life = aB.w;
  int kind = int(aC.y + 0.5);
  vQuad = position.xy;
  if (age < 0.0 || age >= life) {
    // Dead (or not yet born under a rewound clock): collapse the quad outside the frustum.
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColour = vec4(0.0);
    return;
  }
  float t = age / life;
  vec2 xz = aA.xy + aB.xz * age;
  float h = aA.z + aB.y * age + 0.5 * LIFT[kind] * age * age;
  // Motes meander; the others hold the emitted course.
  if (kind == 0 && uCalm < 0.5) {
    xz += 0.35 * vec2(sin(uTime * 0.8 + aC.z * 6.28), cos(uTime * 0.6 + aC.z * 17.0));
    h += 0.2 * sin(uTime * 1.1 + aC.z * 11.0);
  }
  vec3 world = vec3(xz.x, heightAt(xz) + max(h, 0.02), xz.y);
  vec4 view = viewMatrix * vec4(world, 1.0);
  float size = aC.x * (1.0 + GROWTH[kind] * t);
  view.xy += position.xy * size * 0.5;
  gl_Position = projectionMatrix * view;
  float fade = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.55, 1.0, t));
  float flicker = kind == 3 ? 0.7 + 0.3 * mix(sin(uTime * 17.0 + aC.z * 40.0), 0.0, uCalm) : 1.0;
  vColour = vec4(COLOURS[kind] * flicker, OPACITY[kind] * fade);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
varying vec2 vQuad;
varying vec4 vColour;
void main() {
  float r2 = dot(vQuad, vQuad);
  if (r2 > 1.0 || vColour.a <= 0.0) discard;
  // Soft round sprite.
  float soft = 1.0 - r2;
  gl_FragColor = vec4(vColour.rgb, vColour.a * soft * soft);
${LOOK_OUTPUT_GLSL}
}
`;

export interface ParticleStats {
  /** Particles written since start (a counter; the pool itself never grows). */
  emitted: number;
  /** Live part of the ring: the quality budget. */
  budget: number;
}

export interface Particles {
  /** Add to the scene. One mesh, one draw call, for every kind. */
  readonly group: Group;
  readonly stats: ParticleStats;
  /** Fixed size of the instance data in floats; never changes after creation. */
  readonly capacityFloats: number;
  /** Sets the live part of the ring (0 to {@link MAX_PARTICLES}); clears it when it shrinks. */
  setBudget(budget: number): void;
  /** Stage clock in seconds; the shader derives every particle's state from it. */
  setTime(seconds: number): void;
  /**
   * Writes one particle into the ring, overwriting the oldest when full. Velocity is metres
   * per second, `height` metres above the ground.
   */
  emit(
    kind: ParticleKind,
    x: number,
    z: number,
    height: number,
    vx: number,
    vh: number,
    vz: number,
    life: number,
    size: number,
    seed: number,
    now: number,
  ): void;
  /** Hides the mesh when it has nothing to show (zoomed out, or no budget). */
  setActive(active: boolean): void;
  /** Number of particles still alive at `now` (a scan of the live ring: tests and debugging). */
  aliveCount(now: number): number;
  dispose(): void;
}

export interface ParticleOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  readonly budget?: number;
}

export function createParticles(options: ParticleOptions): Particles {
  const data = new Float32Array(MAX_PARTICLES * FLOATS);
  // Born far in the past: every slot starts dead.
  for (let i = 0; i < MAX_PARTICLES; i++) data[i * FLOATS + 3] = -1e9;
  const buffer = new InstancedInterleavedBuffer(data, FLOATS, 1);

  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geometry.setAttribute('aA', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aB', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('aC', new InterleavedBufferAttribute(buffer, 4, 8));
  geometry.instanceCount = 0;

  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uTime: { value: 0 },
      uCalm: CALM_UNIFORM,
      ...options.look.uniforms,
    },
  });
  options.look.bind(material);

  const mesh = new Mesh(geometry, material);
  mesh.name = 'fx-particles';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 5; // after the opaque scene and the banners
  const group = new Group();
  group.name = 'fx';
  group.add(mesh);

  const stats: ParticleStats = { emitted: 0, budget: 0 };
  let head = 0;
  let active = true;

  // Only the slots written since the last upload go to the GPU (one range, reused, so no
  // allocation per emit). `fullUpload` covers a reset, which rewrites every slot.
  let fullUpload = false;
  const dirty = { start: 0, count: 0 };
  buffer.onUpload(() => {
    fullUpload = false;
  });
  const markDirty = (offset: number): void => {
    buffer.needsUpdate = true;
    if (fullUpload) return;
    const ranges = buffer.updateRanges;
    if (ranges.length === 0) {
      dirty.start = offset;
      dirty.count = FLOATS;
      ranges.push(dirty);
    } else {
      const end = Math.max(dirty.start + dirty.count, offset + FLOATS);
      dirty.start = Math.min(dirty.start, offset);
      dirty.count = end - dirty.start;
    }
  };

  const apply = (): void => {
    mesh.visible = active && stats.budget > 0;
  };

  const particles: Particles = {
    group,
    stats,
    capacityFloats: data.length,
    setBudget(budget) {
      const next = Math.max(0, Math.min(MAX_PARTICLES, Math.floor(budget)));
      if (next === stats.budget) return;
      stats.budget = next;
      geometry.instanceCount = next;
      // Shrinking or growing re-seats the ring: start clean rather than keep stale slots.
      for (let i = 0; i < MAX_PARTICLES; i++) data[i * FLOATS + 3] = -1e9;
      head = 0;
      // A full upload (no ranges) until the next upload has happened.
      fullUpload = true;
      buffer.clearUpdateRanges();
      buffer.needsUpdate = true;
      apply();
    },
    setTime(seconds) {
      material.uniforms['uTime']!.value = seconds;
    },
    emit(kind, x, z, height, vx, vh, vz, life, size, seed, now) {
      if (stats.budget === 0) return;
      const o = head * FLOATS;
      data[o] = x;
      data[o + 1] = z;
      data[o + 2] = height;
      data[o + 3] = now;
      data[o + 4] = vx;
      data[o + 5] = vh;
      data[o + 6] = vz;
      data[o + 7] = life;
      data[o + 8] = size;
      data[o + 9] = PARTICLE_KIND_ID[kind];
      data[o + 10] = seed;
      head = (head + 1) % stats.budget;
      stats.emitted++;
      markDirty(o);
    },
    setActive(next) {
      active = next;
      apply();
    },
    aliveCount(now) {
      let n = 0;
      for (let i = 0; i < stats.budget; i++) {
        const age = now - data[i * FLOATS + 3]!;
        if (age >= 0 && age < data[i * FLOATS + 7]!) n++;
      }
      return n;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
  if (options.budget !== undefined) particles.setBudget(options.budget);
  return particles;
}
