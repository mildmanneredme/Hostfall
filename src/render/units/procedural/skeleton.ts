import { CLIPS } from '../placeholder';
import type { Rig } from '../kit';
import type { UnitAsset } from '../vat';

/**
 * Bone-based bake for procedural units (docs/art/procedural-unit-plan.md). Bones exist only
 * here, at load time: every vertex is bound rigidly to one bone, a {@link Motion} fills a
 * {@link PoseBuffer} for each frame of each clip, forward kinematics moves the vertices, and
 * the result is an ordinary {@link UnitAsset} (rest mesh plus baked frames) for the existing
 * instanced VAT renderer. Nothing at run time knows the unit has a skeleton.
 *
 * Conventions match the rest of the unit code: facing -z, +x is the unit's right, feet at
 * y = 0, metres. A positive x rotation swings a hanging limb forward (-z) and tips a standing
 * torso backwards (+z); a positive y rotation turns the unit to its left.
 */

export type Vec3 = readonly [number, number, number];

export interface BoneDef {
  readonly name: string;
  /** Index of the parent bone (always lower than this bone's index), or -1 for the root. */
  readonly parent: number;
  /** Joint position in the rest pose, model space. */
  readonly pivot: Vec3;
}

export class Skeleton<B extends string = string> {
  readonly bones: readonly BoneDef[];
  private readonly byName = new Map<string, number>();

  constructor(bones: readonly (Omit<BoneDef, 'name'> & { name: B })[]) {
    bones.forEach((b, i) => {
      if (b.parent >= i) throw new Error(`Bone ${b.name} must come after its parent`);
      this.byName.set(b.name, i);
    });
    this.bones = bones;
  }

  get count(): number {
    return this.bones.length;
  }

  index(name: B): number {
    const i = this.byName.get(name);
    if (i === undefined) throw new Error(`Unknown bone ${name}`);
    return i;
  }
}

/** Per-bone rotation (Euler x, y, z in radians) and translation (in the parent's space). */
export class PoseBuffer {
  readonly rot: Float64Array;
  readonly pos: Float64Array;
  constructor(count: number) {
    this.rot = new Float64Array(count * 3);
    this.pos = new Float64Array(count * 3);
  }
  clear(): void {
    this.rot.fill(0);
    this.pos.fill(0);
  }
  setRot(bone: number, x: number, y: number, z: number): void {
    this.rot[bone * 3] = x;
    this.rot[bone * 3 + 1] = y;
    this.rot[bone * 3 + 2] = z;
  }
  addRot(bone: number, x: number, y: number, z: number): void {
    this.rot[bone * 3]! += x;
    this.rot[bone * 3 + 1]! += y;
    this.rot[bone * 3 + 2]! += z;
  }
  addPos(bone: number, x: number, y: number, z: number): void {
    this.pos[bone * 3]! += x;
    this.pos[bone * 3 + 1]! += y;
    this.pos[bone * 3 + 2]! += z;
  }
}

/**
 * A motion fills `out` (already cleared) for `clip` (0 idle, 1 walk, 2 attack, 3 die) at phase
 * `p`: [0, 1) for looping clips, [0, 1] inclusive for the one-shot.
 */
export type Motion = (clip: number, p: number, out: PoseBuffer) => void;

export interface BakeOptions {
  /** Bones whose vertices are soles: locomotion clips are shifted so the lowest sole touches y = 0. */
  readonly groundBones: readonly number[];
}

/**
 * Bakes `rig` (parts bound to bone indices through `rig.roles` as bone names) into a unit
 * asset by forward kinematics. The rest mesh is untouched; every clip frame is the rest
 * mesh moved by the pose, grounded so soles meet the floor (never below it).
 */
export function bakeSkeleton(
  rig: Rig<string>,
  skeleton: Skeleton,
  motion: Motion,
  options: BakeOptions,
): UnitAsset {
  const vertexCount = rig.positions.length / 3;
  if (vertexCount > 4096)
    throw new Error(`Vertex animation texture needs width <= 4096, got ${vertexCount}`);
  const boneOf = Uint16Array.from(rig.roles, (name) => skeleton.index(name));
  const positions = Float32Array.from(rig.positions);
  const normals = Float32Array.from(rig.normals);
  const n = skeleton.count;
  const ground = new Set(options.groundBones);
  const pose = new PoseBuffer(n);
  // World matrices (3 x 4, row major) per bone, then skin matrices (world * translate(-pivot)).
  const skin = new Float64Array(n * 12);

  let frameCount = 0;
  const clips = CLIPS.map((clip) => {
    const info = { ...clip, start: frameCount };
    frameCount += clip.frames;
    return info;
  });
  const frames = new Float32Array(frameCount * vertexCount * 3);
  const frameNormals = new Float32Array(frameCount * vertexCount * 3);

  let row = 0;
  clips.forEach((clip, clipId) => {
    for (let f = 0; f < clip.frames; f++) {
      const p = clip.loop ? f / clip.frames : f / (clip.frames - 1);
      pose.clear();
      motion(clipId, p, pose);
      computeSkin(skeleton, pose, skin);
      const base = row * vertexCount * 3;
      let minAll = Infinity;
      let minSole = Infinity;
      for (let v = 0; v < vertexCount; v++) {
        const b = boneOf[v]! * 12;
        const x = positions[v * 3]!;
        const y = positions[v * 3 + 1]!;
        const z = positions[v * 3 + 2]!;
        const o = base + v * 3;
        const nx = normals[v * 3]!;
        const ny = normals[v * 3 + 1]!;
        const nz = normals[v * 3 + 2]!;
        const wy = skin[b + 4]! * x + skin[b + 5]! * y + skin[b + 6]! * z + skin[b + 7]!;
        frames[o] = skin[b]! * x + skin[b + 1]! * y + skin[b + 2]! * z + skin[b + 3]!;
        frames[o + 1] = wy;
        frames[o + 2] = skin[b + 8]! * x + skin[b + 9]! * y + skin[b + 10]! * z + skin[b + 11]!;
        frameNormals[o] = skin[b]! * nx + skin[b + 1]! * ny + skin[b + 2]! * nz;
        frameNormals[o + 1] = skin[b + 4]! * nx + skin[b + 5]! * ny + skin[b + 6]! * nz;
        frameNormals[o + 2] = skin[b + 8]! * nx + skin[b + 9]! * ny + skin[b + 10]! * nz;
        if (wy < minAll) minAll = wy;
        if (ground.has(boneOf[v]!) && wy < minSole) minSole = wy;
      }
      // Idle and walk plant the lowest sole on the floor; other clips only lift out of it.
      const locomotion = clipId <= 1 && minSole < Infinity;
      const shift = locomotion ? -minSole : Math.max(0, -minAll);
      if (shift !== 0) for (let v = 0; v < vertexCount; v++) frames[base + v * 3 + 1]! += shift;
      row++;
    }
  });

  return {
    vertexCount,
    positions,
    normals,
    indices: Uint16Array.from(rig.indices),
    colours: Float32Array.from(rig.colours),
    surf: Float32Array.from(rig.surf),
    frames,
    frameNormals,
    frameCount,
    clips,
    ...(rig.uvs.some((v, i) => i % 3 === 2 && v >= 0) ? { uvs: Float32Array.from(rig.uvs) } : {}),
  };
}

function computeSkin(skeleton: Skeleton, pose: PoseBuffer, skin: Float64Array): void {
  const bones = skeleton.bones;
  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i]!;
    const parent = bone.parent;
    const parentPivot = parent >= 0 ? bones[parent]!.pivot : ([0, 0, 0] as const);
    const tx = bone.pivot[0] - parentPivot[0] + pose.pos[i * 3]!;
    const ty = bone.pivot[1] - parentPivot[1] + pose.pos[i * 3 + 1]!;
    const tz = bone.pivot[2] - parentPivot[2] + pose.pos[i * 3 + 2]!;
    // Local rotation R = Ry * Rz * Rx.
    const ax = pose.rot[i * 3]!;
    const ay = pose.rot[i * 3 + 1]!;
    const az = pose.rot[i * 3 + 2]!;
    const cx = Math.cos(ax);
    const sx = Math.sin(ax);
    const cy = Math.cos(ay);
    const sy = Math.sin(ay);
    const cz = Math.cos(az);
    const sz = Math.sin(az);
    // Rx = [1 0 0; 0 c -s; 0 s c], Rz = [c -s 0; s c 0; 0 0 1], Ry = [c 0 s; 0 1 0; -s 0 c].
    // Rz * Rx:
    const m00 = cz;
    const m01 = -sz * cx;
    const m02 = sz * sx;
    const m10 = sz;
    const m11 = cz * cx;
    const m12 = -cz * sx;
    const m20 = 0;
    const m21 = sx;
    const m22 = cx;
    // Ry * (Rz * Rx):
    const r00 = cy * m00 + sy * m20;
    const r01 = cy * m01 + sy * m21;
    const r02 = cy * m02 + sy * m22;
    const r10 = m10;
    const r11 = m11;
    const r12 = m12;
    const r20 = -sy * m00 + cy * m20;
    const r21 = -sy * m01 + cy * m21;
    const r22 = -sy * m02 + cy * m22;
    // World = parentWorld * [R | t], kept in a scratch slot per bone (skin holds world until
    // converted below, so convert after all bones: store world in the same array first).
    const w = i * 12;
    if (parent < 0) {
      worldScratch[w] = r00;
      worldScratch[w + 1] = r01;
      worldScratch[w + 2] = r02;
      worldScratch[w + 3] = tx;
      worldScratch[w + 4] = r10;
      worldScratch[w + 5] = r11;
      worldScratch[w + 6] = r12;
      worldScratch[w + 7] = ty;
      worldScratch[w + 8] = r20;
      worldScratch[w + 9] = r21;
      worldScratch[w + 10] = r22;
      worldScratch[w + 11] = tz;
    } else {
      const q = parent * 12;
      const p = worldScratch;
      p[w] = p[q]! * r00 + p[q + 1]! * r10 + p[q + 2]! * r20;
      p[w + 1] = p[q]! * r01 + p[q + 1]! * r11 + p[q + 2]! * r21;
      p[w + 2] = p[q]! * r02 + p[q + 1]! * r12 + p[q + 2]! * r22;
      p[w + 3] = p[q]! * tx + p[q + 1]! * ty + p[q + 2]! * tz + p[q + 3]!;
      p[w + 4] = p[q + 4]! * r00 + p[q + 5]! * r10 + p[q + 6]! * r20;
      p[w + 5] = p[q + 4]! * r01 + p[q + 5]! * r11 + p[q + 6]! * r21;
      p[w + 6] = p[q + 4]! * r02 + p[q + 5]! * r12 + p[q + 6]! * r22;
      p[w + 7] = p[q + 4]! * tx + p[q + 5]! * ty + p[q + 6]! * tz + p[q + 7]!;
      p[w + 8] = p[q + 8]! * r00 + p[q + 9]! * r10 + p[q + 10]! * r20;
      p[w + 9] = p[q + 8]! * r01 + p[q + 9]! * r11 + p[q + 10]! * r21;
      p[w + 10] = p[q + 8]! * r02 + p[q + 9]! * r12 + p[q + 10]! * r22;
      p[w + 11] = p[q + 8]! * tx + p[q + 9]! * ty + p[q + 10]! * tz + p[q + 11]!;
    }
    // Skin = world * translate(-pivot): same linear part, translation minus linear * pivot.
    const px = bone.pivot[0];
    const py = bone.pivot[1];
    const pz = bone.pivot[2];
    for (let k = 0; k < 3; k++) {
      const a = worldScratch[w + k * 4]!;
      const b = worldScratch[w + k * 4 + 1]!;
      const c = worldScratch[w + k * 4 + 2]!;
      skin[w + k * 4] = a;
      skin[w + k * 4 + 1] = b;
      skin[w + k * 4 + 2] = c;
      skin[w + k * 4 + 3] = worldScratch[w + k * 4 + 3]! - (a * px + b * py + c * pz);
    }
  }
}

/** Scratch for world matrices (bones in a unit rarely exceed 32). */
const worldScratch = new Float64Array(64 * 12);
