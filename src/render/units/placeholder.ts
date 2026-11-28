import { BoxGeometry } from 'three';
import { CLIP_COUNT, type ClipInfo, type UnitAsset } from './vat';

/**
 * Procedural placeholder soldiers (docs/06 section 2): a blocky humanoid built from boxes
 * plus a weapon prop, and four clips (idle bob, walk cycle, attack lunge, death fall)
 * evaluated per frame into a {@link UnitAsset}, the same shape real assets will have.
 * Facing is -z (north), +x is the soldier's right, feet at y = 0.
 */

export type PropKind = 'rifle' | 'shield' | 'blade' | 'crate';

export interface PlaceholderRecipe {
  /** Uniform body scale (1 is about 1.8 m tall). */
  readonly scale: number;
  /** Extra width, for broad or armoured silhouettes. */
  readonly width: number;
  readonly prop: PropKind;
}

export type Role = 'torso' | 'head' | 'legL' | 'legR' | 'armL' | 'armR';

interface Part {
  readonly role: Role;
  readonly size: readonly [number, number, number];
  readonly centre: readonly [number, number, number];
}

const BODY: readonly Part[] = [
  { role: 'torso', size: [0.5, 0.7, 0.3], centre: [0, 1.15, 0] },
  { role: 'head', size: [0.28, 0.28, 0.28], centre: [0, 1.67, 0] },
  { role: 'legL', size: [0.2, 0.8, 0.22], centre: [-0.13, 0.4, 0] },
  { role: 'legR', size: [0.2, 0.8, 0.22], centre: [0.13, 0.4, 0] },
  { role: 'armL', size: [0.14, 0.65, 0.14], centre: [-0.34, 1.12, 0] },
  { role: 'armR', size: [0.14, 0.65, 0.14], centre: [0.34, 1.12, 0] },
];

/** Reduced body for L1: arms are dropped and both legs become one box, so 4 boxes in all. */
const LOW_BODY: readonly Part[] = [
  { role: 'torso', size: [0.5, 0.7, 0.3], centre: [0, 1.15, 0] },
  { role: 'head', size: [0.28, 0.28, 0.28], centre: [0, 1.67, 0] },
  { role: 'torso', size: [0.46, 0.8, 0.22], centre: [0, 0.4, 0] },
];

const PROPS: Record<PropKind, { role: Role; part: Part }> = {
  rifle: {
    role: 'armR',
    part: { role: 'armR', size: [0.07, 0.07, 0.95], centre: [0.34, 1.0, -0.4] },
  },
  shield: {
    role: 'armL',
    part: { role: 'armL', size: [0.1, 0.75, 0.5], centre: [-0.46, 1.1, -0.1] },
  },
  blade: {
    role: 'armR',
    part: { role: 'armR', size: [0.05, 0.05, 0.55], centre: [0.34, 0.85, -0.3] },
  },
  crate: {
    role: 'torso',
    part: { role: 'torso', size: [0.62, 0.5, 0.4], centre: [0, 1.25, 0.35] },
  },
};

/** Joint pivots (hip and shoulder heights); other roles pivot at the origin. */
export type Pivots = Record<Role, readonly [number, number, number]>;

const PIVOT: Pivots = {
  torso: [0, 0, 0],
  head: [0, 0, 0],
  legL: [-0.13, 0.8, 0],
  legR: [0.13, 0.8, 0],
  armL: [-0.34, 1.45, 0],
  armR: [0.34, 1.45, 0],
};

const TAU = Math.PI * 2;

interface Pose {
  /** Rotation about x per role, radians; positive swings a hanging limb forward (-z). */
  readonly swing: Record<Role, number>;
  /** Whole-body rotation about the feet; positive tips the top backwards (+z). */
  readonly tip: number;
  readonly bob: number;
  readonly lunge: number;
}

export function pose(clip: number, p: number): Pose {
  const s = Math.sin(TAU * p);
  const swing: Record<Role, number> = { torso: 0, head: 0, legL: 0, legR: 0, armL: 0, armR: 0 };
  switch (clip) {
    case 0: // idle: breathing bob and a little arm sway
      swing.armL = 0.06 * s;
      swing.armR = -0.06 * s;
      return { swing, tip: 0, bob: 0.02 * s, lunge: 0 };
    case 1: // walk: opposite legs and arms, two bobs per cycle
      swing.legL = 0.7 * s;
      swing.legR = -0.7 * s;
      swing.armL = -0.5 * s;
      swing.armR = 0.5 * s;
      return { swing, tip: 0, bob: 0.04 * Math.cos(2 * TAU * p), lunge: 0 };
    case 2: {
      // attack: thrust the weapon arm forward while stepping into a lunge, then recover
      const k = Math.sin(Math.PI * p);
      swing.armR = 1.7 * k;
      swing.armL = 0.4 * k;
      swing.legL = 0.5 * k;
      swing.legR = -0.4 * k;
      return { swing, tip: -0.18 * k, bob: 0, lunge: 0.3 * k };
    }
    default: {
      // die: tip over backwards with arms flung up, then hold (p runs 0 to 1 inclusive)
      const e = p * p * (3 - 2 * p);
      swing.armL = 1.4 * e;
      swing.armR = 1.1 * e;
      swing.legL = -0.3 * e;
      swing.legR = 0.2 * e;
      return { swing, tip: (Math.PI / 2) * e, bob: -0.1 * e, lunge: 0 };
    }
  }
}

export const CLIPS: readonly Omit<ClipInfo, 'start'>[] = [
  { name: 'idle', frames: 16, fps: 6, loop: true },
  { name: 'walk', frames: 16, fps: 12, loop: true },
  { name: 'attack', frames: 16, fps: 12, loop: true },
  { name: 'die', frames: 12, fps: 12, loop: false },
];

/**
 * Builds a placeholder unit: rest mesh plus baked frames for idle, walk, attack and die.
 * `detail` 0 is the full mesh (7 boxes, 84 triangles), 1 the reduced L1 mesh (4 boxes,
 * 48 triangles) with the same clips.
 */
export function buildPlaceholderUnit(recipe: PlaceholderRecipe, detail: 0 | 1 = 0): UnitAsset {
  const prop = PROPS[recipe.prop];
  const parts: readonly Part[] = [...(detail === 0 ? BODY : LOW_BODY), prop.part];

  // Gather unit-scale box geometry for every part into one indexed mesh.
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const partOfVertex: Role[] = [];
  for (const part of parts) {
    const box = new BoxGeometry(part.size[0] * recipe.width, part.size[1], part.size[2]);
    const pos = box.getAttribute('position');
    const nrm = box.getAttribute('normal');
    const idx = box.getIndex();
    if (!idx) throw new Error('BoxGeometry is indexed');
    const base = positions.length / 3;
    for (let i = 0; i < pos.count; i++) {
      positions.push(
        (pos.getX(i) + part.centre[0] * recipe.width) * recipe.scale,
        (pos.getY(i) + part.centre[1]) * recipe.scale,
        (pos.getZ(i) + part.centre[2]) * recipe.scale,
      );
      normals.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      partOfVertex.push(part.role);
    }
    for (let i = 0; i < idx.count; i++) indices.push(base + idx.getX(i));
    box.dispose();
  }
  const vertexCount = positions.length / 3;
  if (vertexCount > 65535) throw new Error('Too many vertices for 16-bit indices');

  const baked = bakeClips(positions, normals, partOfVertex, recipe.scale, PIVOT);
  const colours = new Float32Array(vertexCount * 3).fill(0.4);
  const surf = new Float32Array(vertexCount * 2);
  for (let v = 0; v < vertexCount; v++) surf[v * 2] = positions[v * 3 + 1]! > 1.0 ? 1 : 0;

  return {
    vertexCount,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint16Array.from(indices),
    colours,
    surf,
    ...baked,
  };
}

export interface BakedClips {
  readonly frames: Float32Array;
  readonly frameNormals: Float32Array;
  readonly frameCount: number;
  readonly clips: readonly ClipInfo[];
}

/**
 * Evaluates the four clips for a rest mesh whose vertices each belong to a {@link Role}.
 * `scale` scales the pivots and the bob and lunge distances (a recipe's uniform scale).
 */
export function bakeClips(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  partOfVertex: readonly Role[],
  scale: number,
  pivots: Pivots,
): BakedClips {
  const vertexCount = positions.length / 3;
  const clips: ClipInfo[] = [];
  let frameCount = 0;
  for (const clip of CLIPS) {
    clips.push({ ...clip, start: frameCount });
    frameCount += clip.frames;
  }
  if (clips.length !== CLIP_COUNT) throw new Error('Clip table out of sync with CLIP_COUNT');

  const frames = new Float32Array(frameCount * vertexCount * 3);
  const frameNormals = new Float32Array(frameCount * vertexCount * 3);
  let row = 0;
  clips.forEach((clip, clipId) => {
    for (let f = 0; f < clip.frames; f++) {
      // Looping clips sample [0, 1); the one-shot clip samples [0, 1] so it ends fully fallen.
      const p = clip.loop ? f / clip.frames : f / (clip.frames - 1);
      const pz = pose(clipId, p);
      const cosT = Math.cos(pz.tip);
      const sinT = Math.sin(pz.tip);
      for (let v = 0; v < vertexCount; v++) {
        const role = partOfVertex[v] as Role;
        const pivot = pivots[role];
        const py = pivot[1] * scale;
        const pzv = pivot[2] * scale;
        const x = positions[v * 3] as number;
        let y = positions[v * 3 + 1] as number;
        let z = positions[v * 3 + 2] as number;
        // Limb swing about the joint.
        const a = pz.swing[role];
        const dy = y - py;
        const dz = z - pzv;
        y = py + dy * Math.cos(a) - dz * Math.sin(a);
        z = pzv + dy * Math.sin(a) + dz * Math.cos(a);
        // Whole-body tip about the feet, then lunge and bob.
        const ty = y * cosT - z * sinT;
        const tz = y * sinT + z * cosT;
        const o = (row * vertexCount + v) * 3;
        frames[o] = x;
        frames[o + 1] = ty + pz.bob * scale;
        frames[o + 2] = tz - pz.lunge * scale;
        // The normal turns with the same limb swing and body tip (no translation).
        const nx = normals[v * 3] as number;
        let ny = normals[v * 3 + 1] as number;
        let nz = normals[v * 3 + 2] as number;
        const sy = ny * Math.cos(a) - nz * Math.sin(a);
        const sz = ny * Math.sin(a) + nz * Math.cos(a);
        ny = sy * cosT - sz * sinT;
        nz = sy * sinT + sz * cosT;
        frameNormals[o] = nx;
        frameNormals[o + 1] = ny;
        frameNormals[o + 2] = nz;
      }
      row++;
    }
  });

  return { frames, frameNormals, frameCount, clips };
}
