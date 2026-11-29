import {
  type BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
  type BufferGeometry,
  type DataTexture,
} from 'three';
import type { Look } from '../look/look';
import { HEIGHT_GLSL } from '../materials/heightSampling';
import { CAMERA_GLSL, LIGHT_GLSL, LOOK_OUTPUT_GLSL } from '../materials/lightingGlsl';
import { TEAM_COLOURS } from '../materials/unitMaterial';
import { CALM_UNIFORM } from '../motion';
import { structureModel } from './models';

/**
 * Structure renderer (M7 visuals): one instanced draw per distinct model, filled from the
 * snapshot's structure section. Structures are static between snapshots, so there is nothing to
 * interpolate; the buffers are rewritten only when a snapshot is applied. States are drawn, not
 * decided: a structure under construction rises out of the ground behind a scaffold of gaps,
 * damage darkens the walls, and the windows glow while it is producing.
 */

/** What the renderer needs from a snapshot: structural, so render imports no sim reader. */
export interface StructureSource {
  readonly structureCount: number;
  structX(i: number): number;
  structZ(i: number): number;
  structKind(i: number): number;
  structOwner(i: number): number;
  structFlags(i: number): number;
  structHp(i: number): number;
  structBuild(i: number): number;
}

/** One entry of the match's structure list, by kind index. */
export interface StructureKindInfo {
  /** The definition's `render.mesh`. */
  readonly mesh: string;
  /** Footprint radius in metres; the model is scaled to it. */
  readonly radius: number;
}

export interface StructureRenderer {
  readonly group: Group;
  /** Tells the renderer the match's structure list (call once per match, before `apply`). */
  setKinds(kinds: readonly StructureKindInfo[]): void;
  /** Rewrites the instance buffers from a snapshot. */
  apply(source: StructureSource): void;
  /** Structures drawn by the last `apply`. */
  readonly count: number;
  /** Draw calls this renderer makes (one per distinct model in use). */
  drawCalls(): number;
  dispose(): void;
}

export interface StructureRendererOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  /** Most structures per snapshot; default 512, the snapshot's own cap. */
  readonly capacity?: number;
}

const vertexShader = /* glsl */ `
${HEIGHT_GLSL}
attribute vec4 aPlace; // x, z, scale, rotation
attribute vec4 aState; // owner, build 0..1, hp 0..1, flags
attribute vec3 color;
attribute float aPart;
attribute float aHeight;
uniform vec3 uTeam[8];

varying vec3 vAlbedo;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vHeight;
varying float vPart;
varying vec4 vState;

vec3 srgbToLinearV(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

void main() {
  float build = clamp(aState.y, 0.0, 1.0);
  float c = cos(aPlace.w);
  float sn = sin(aPlace.w);
  vec3 local = position * aPlace.z;
  // Rises out of the ground as it is built.
  local.y *= mix(0.1, 1.0, build);
  vec3 rotated = vec3(c * local.x - sn * local.z, local.y, sn * local.x + c * local.z);
  vec3 nrm = vec3(c * normal.x - sn * normal.z, normal.y, sn * normal.x + c * normal.z);
  vec2 xz = aPlace.xy;
  // Sunk a little so a slope under the footprint does not leave a gap at the downhill edge.
  vec3 world = vec3(xz.x, heightAt(xz) - 0.12 * aPlace.z, xz.y) + rotated;
  vec3 base = srgbToLinearV(color);
  vec3 team = uTeam[int(clamp(aState.x, 0.0, 7.0))];
  // The authored colour of a team part only carries shading.
  vAlbedo = mix(base, team * (base.g * 1.3 + 0.05), step(0.5, aPart) * step(aPart, 1.5));
  vNormal = nrm;
  vWorld = world;
  vHeight = aHeight;
  vPart = aPart;
  vState = aState;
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
uniform float uCalm;
varying float vHeight;
varying float vPart;
varying vec4 vState;
void main() {
  float build = clamp(vState.y, 0.0, 1.0);
  float hp = clamp(vState.z, 0.0, 1.0);
  float flags = vState.w;
  vec3 albedo = vAlbedo;
  if (build < 0.999) {
    // Scaffold: horizontal bands of the wall are missing until it is finished.
    float band = fract(vWorld.y * 3.2);
    if (band > 0.58 && build < 0.9) discard;
    albedo = mix(albedo, vec3(0.2, 0.12, 0.06), min(1.0, (1.0 - build) * 1.6));
  }
  // Damage soots the walls.
  albedo *= mix(0.45, 1.0, smoothstep(0.0, 0.6, hp));
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  Surface surface;
  surface.albedo = albedo;
  surface.normal = n;
  surface.roughness = vPart > 1.5 ? 0.35 : 0.85;
  surface.metalness = 0.0;
  vec2 baked = bakedLight(vWorld.xz);
  surface.ao = mix(0.5, 1.0, smoothstep(0.0, 0.45, vHeight)) * mix(0.75, 1.0, baked.y);
  surface.sunVis = mix(1.0, baked.x, 0.5) * shadowVis(vWorld, n);
  vec3 emissive = vec3(0.0);
  if (vPart > 1.5 && build > 0.999) {
    // Flags are Complete 1, Linked 2, Producing 4 (StructureFlag): producing is bit 4.
    float producing = step(3.5, mod(flags, 8.0));
    float pulse = mix(0.75 + 0.25 * sin(uHazeParams.w * 2.6 + vWorld.x * 0.7 + vWorld.z * 0.5), 1.0, uCalm);
    emissive = vec3(1.0, 0.55, 0.18) * mix(0.18, 1.2 * pulse, producing);
  }
  surface.emissive = emissive;
  gl_FragColor = vec4(shadePbr(surface, cameraDirection(), vWorld), 1.0);
${LOOK_OUTPUT_GLSL}
}
`;

interface Bucket {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly place: Float32Array;
  readonly state: Float32Array;
  readonly placeAttr: InstancedBufferAttribute;
  readonly stateAttr: InstancedBufferAttribute;
  count: number;
}

export function createStructureRenderer(options: StructureRendererOptions): StructureRenderer {
  const capacity = options.capacity ?? 512;
  const group = new Group();
  group.name = 'structures';
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uHeight: { value: options.heightTexture },
      uSamples: { value: new Vector2(options.samples, options.samples) },
      uMapSize: { value: (options.samples - 1) * options.cellSize },
      uTeam: { value: TEAM_COLOURS },
      uCalm: CALM_UNIFORM,
      ...options.look.uniforms,
    },
  });
  options.look.bind(material);

  let buckets: Bucket[] = [];
  let kindBucket = new Int16Array(0);
  let kindScale = new Float32Array(0);
  let drawn = 0;

  function disposeBuckets(): void {
    for (const b of buckets) {
      group.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    buckets = [];
  }

  function makeBucket(model: BufferGeometry, name: string): Bucket {
    const geometry = new InstancedBufferGeometry();
    for (const attr of ['position', 'normal', 'color', 'aPart', 'aHeight']) {
      geometry.setAttribute(attr, model.getAttribute(attr) as BufferAttribute);
    }
    const place = new Float32Array(capacity * 4);
    const state = new Float32Array(capacity * 4);
    const placeAttr = new InstancedBufferAttribute(place, 4);
    const stateAttr = new InstancedBufferAttribute(state, 4);
    geometry.setAttribute('aPlace', placeAttr);
    geometry.setAttribute('aState', stateAttr);
    geometry.instanceCount = 0;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.name = `structures-${name}`;
    group.add(mesh);
    return { mesh, place, state, placeAttr, stateAttr, count: 0 };
  }

  return {
    group,
    setKinds(kinds) {
      disposeBuckets();
      kindBucket = new Int16Array(kinds.length).fill(-1);
      kindScale = new Float32Array(kinds.length);
      const byMesh = new Map<string, number>();
      kinds.forEach((k, i) => {
        let index = byMesh.get(k.mesh);
        if (index === undefined) {
          index = buckets.length;
          byMesh.set(k.mesh, index);
          buckets.push(makeBucket(structureModel(k.mesh), k.mesh));
        }
        kindBucket[i] = index;
        kindScale[i] = k.radius;
      });
    },
    apply(source) {
      for (const b of buckets) b.count = 0;
      let total = 0;
      const n = Math.min(source.structureCount, capacity);
      for (let i = 0; i < n; i++) {
        const kind = source.structKind(i);
        const bi = kind < kindBucket.length ? (kindBucket[kind] ?? -1) : -1;
        if (bi < 0) continue;
        const b = buckets[bi]!;
        if (b.count >= capacity) continue;
        const o = b.count * 4;
        const owner = source.structOwner(i);
        b.place[o] = source.structX(i);
        b.place[o + 1] = source.structZ(i);
        b.place[o + 2] = kindScale[kind]!;
        b.place[o + 3] = owner === 0 ? 0 : Math.PI; // the seats face each other
        b.state[o] = owner;
        b.state[o + 1] = source.structBuild(i) / 100;
        b.state[o + 2] = source.structHp(i) / 100;
        b.state[o + 3] = source.structFlags(i);
        b.count++;
        total++;
      }
      for (const b of buckets) {
        b.mesh.geometry.instanceCount = b.count;
        b.mesh.visible = b.count > 0;
        b.placeAttr.needsUpdate = true;
        b.stateAttr.needsUpdate = true;
      }
      drawn = total;
    },
    get count() {
      return drawn;
    },
    drawCalls() {
      let calls = 0;
      for (const b of buckets) if (b.count > 0) calls++;
      return calls;
    },
    dispose() {
      disposeBuckets();
      material.dispose();
    },
  };
}
