import {
  type AnimationClip,
  AnimationMixer,
  BufferAttribute,
  BufferGeometry,
  Color,
  type Material,
  Matrix3,
  type Mesh,
  type Object3D,
  SRGBColorSpace,
  type SkinnedMesh,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { bakeClips, CLIPS, type Pivots, type Role } from '../placeholder';
import {
  CLIP_COUNT,
  type ClipInfo,
  MATERIAL_CLOTH,
  MATERIAL_GLAZE,
  MATERIAL_GLOW,
  MATERIAL_METAL,
  type UnitAsset,
} from '../vat';

/**
 * glTF unit import (art doc 1.1a and section 3, pulled forward from M12-T1). A `.glb` becomes
 * the same {@link UnitAsset} the procedural recipes make, at L0, L1 and as a shadow proxy:
 *
 *  - every mesh is merged into one indexed mesh, normalised to a height with the feet at y = 0
 *    and the unit facing -z;
 *  - material slots map to the four material classes and the team mask by name
 *    ({@link classifyMaterial});
 *  - meshopt decimation brings it to the triangle budgets, carrying every vertex attribute;
 *  - clips named idle, walk, attack and die are baked from the skeleton when the file has them,
 *    else the procedural clips run on body regions found from the mesh ({@link assignRoles}).
 *
 * This module and three's loader and simplifier load with a dynamic `import()`; nothing in
 * the entry bundle depends on them.
 */

export interface GlbUnitOptions {
  /** Standing height in metres after import; 1.8 is the recipes' unit height. */
  readonly height?: number;
  /** Turns the model about y, in degrees, when the file faces another way than -z. */
  readonly yawDegrees?: number;
  /** Triangle budgets (the recipes' tested caps; the art doc caps are 800 and 150). */
  readonly l0Triangles?: number;
  readonly l1Triangles?: number;
  readonly proxyTriangles?: number;
}

export interface GlbUnitSet {
  readonly l0: UnitAsset;
  readonly l1: UnitAsset;
  /** The few-dozen-triangle body that casts the shadow of L1 soldiers. */
  readonly proxy: UnitAsset;
  readonly report: GlbImportReport;
}

export interface GlbImportReport {
  readonly sourceTriangles: number;
  readonly triangles: { readonly l0: number; readonly l1: number; readonly proxy: number };
  readonly clips: 'authored' | 'procedural';
  readonly materials: Readonly<Record<string, string>>;
}

export const DEFAULT_GLB_BUDGET = { l0: 300, l1: 80, proxy: 40 } as const;

/** Maps a glTF material name to the team mask and material class the unit shaders understand. */
export function classifyMaterial(
  name: string,
  emissive = false,
): { mask: number; material: number; label: string } {
  const n = name.toLowerCase();
  const mask = /team|faction|owner/.test(n) ? 1 : 0;
  if (emissive || /glow|emissive|ember|lantern|furnace/.test(n)) {
    return { mask, material: MATERIAL_GLOW, label: 'glow' };
  }
  if (/metal|brass|steel|iron|armou?r|bronze/.test(n)) {
    return { mask, material: MATERIAL_METAL, label: 'metal' };
  }
  if (/glaze|glass|wet|ceramic|enamel/.test(n)) {
    return { mask, material: MATERIAL_GLAZE, label: 'glaze' };
  }
  return { mask, material: MATERIAL_CLOTH, label: 'cloth' };
}

interface Merged {
  positions: Float32Array;
  normals: Float32Array;
  colours: Float32Array;
  surf: Float32Array;
  indices: Uint32Array;
  /** Every mesh of the scene, in merge order. */
  meshes: Mesh[];
  /** The skinned meshes among `meshes` (their skeletons are updated per animation frame). */
  skinned: SkinnedMesh[];
  /** The mesh each vertex came from (an index into `meshes`) and its index inside that mesh. */
  sourceMesh: Int16Array;
  sourceVertex: Uint32Array;
  materials: Record<string, string>;
}

const _v = new Vector3();
const _n = new Vector3();
const _c = new Color();

/** Merges every mesh of the scene (rest pose, world space) into one set of vertex arrays. */
export function mergeScene(root: Object3D): Merged {
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  let vertexCount = 0;
  let indexCount = 0;
  for (const m of meshes) {
    const pos = m.geometry.getAttribute('position');
    if (!pos) throw new Error('glTF mesh without positions');
    vertexCount += pos.count;
    indexCount += m.geometry.getIndex()?.count ?? pos.count;
  }
  if (vertexCount === 0) throw new Error('glTF has no meshes');

  const out: Merged = {
    positions: new Float32Array(vertexCount * 3),
    normals: new Float32Array(vertexCount * 3),
    colours: new Float32Array(vertexCount * 3),
    surf: new Float32Array(vertexCount * 2),
    indices: new Uint32Array(indexCount),
    meshes,
    skinned: [],
    sourceMesh: new Int16Array(vertexCount).fill(-1),
    sourceVertex: new Uint32Array(vertexCount),
    materials: {},
  };
  const normalMatrix = new Matrix3();
  let vBase = 0;
  let iBase = 0;
  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    const col = geo.getAttribute('color');
    const isSkinned = (mesh as SkinnedMesh).isSkinnedMesh === true;
    if (isSkinned) out.skinned.push(mesh as SkinnedMesh);
    const meshIndex = meshes.indexOf(mesh);
    // Rest pose for skinned meshes: the bind matrix puts the geometry where the bones expect it.
    const world = mesh.matrixWorld;
    normalMatrix.getNormalMatrix(world);

    const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups =
      geo.groups.length > 0 ? geo.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    const vertexSurf = new Float32Array(pos.count * 2);
    const vertexColour = new Float32Array(pos.count * 3);
    const index = geo.getIndex();
    const triCount = index ? index.count : pos.count;
    for (const group of groups) {
      const material = materials[group.materialIndex ?? 0] ?? materials[0]!;
      const std = material as Material & {
        color?: Color;
        emissive?: Color;
        emissiveIntensity?: number;
      };
      const emissive =
        !!std.emissive && (std.emissiveIntensity ?? 1) > 0 && std.emissive.getHex() !== 0;
      const cls = classifyMaterial(material.name || '', emissive);
      out.materials[material.name || '(unnamed)'] =
        `${cls.label}${cls.mask > 0 ? ' + team mask' : ''}`;
      const base = std.color ?? _c.setRGB(0.5, 0.5, 0.5);
      base.getRGB(_c, SRGBColorSpace);
      const [r, g, b] = [_c.r, _c.g, _c.b];
      const end = Math.min(triCount, group.start + group.count);
      for (let i = group.start; i < end; i++) {
        const vi = index ? index.getX(i) : i;
        vertexSurf[vi * 2] = cls.mask;
        vertexSurf[vi * 2 + 1] = cls.material;
        vertexColour[vi * 3] = r;
        vertexColour[vi * 3 + 1] = g;
        vertexColour[vi * 3 + 2] = b;
      }
    }

    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(world);
      const o = (vBase + i) * 3;
      out.positions[o] = _v.x;
      out.positions[o + 1] = _v.y;
      out.positions[o + 2] = _v.z;
      if (nrm) {
        _n.fromBufferAttribute(nrm, i).applyNormalMatrix(normalMatrix).normalize();
      } else {
        _n.set(0, 1, 0);
      }
      out.normals[o] = _n.x;
      out.normals[o + 1] = _n.y;
      out.normals[o + 2] = _n.z;
      let cr = vertexColour[i * 3]!;
      let cg = vertexColour[i * 3 + 1]!;
      let cb = vertexColour[i * 3 + 2]!;
      if (col) {
        // COLOR_0 multiplies the material colour (both linear in the file; stored here as sRGB).
        _c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
        _c.convertLinearToSRGB();
        cr *= _c.r;
        cg *= _c.g;
        cb *= _c.b;
      }
      out.colours[o] = cr;
      out.colours[o + 1] = cg;
      out.colours[o + 2] = cb;
      out.surf[(vBase + i) * 2] = vertexSurf[i * 2]!;
      out.surf[(vBase + i) * 2 + 1] = vertexSurf[i * 2 + 1]!;
      out.sourceMesh[vBase + i] = meshIndex;
      out.sourceVertex[vBase + i] = i;
    }
    for (let i = 0; i < triCount; i++) {
      out.indices[iBase + i] = vBase + (index ? index.getX(i) : i);
    }
    vBase += pos.count;
    iBase += triCount;
  }
  return out;
}

/** Scale, offset and turn that put the model at `height` with the feet at y = 0, centred. */
export interface Normalisation {
  readonly scale: number;
  readonly offset: Vector3;
  readonly yaw: number;
}

/** Computes the normalisation from the merged rest pose (applied with {@link applyNormalisation}). */
export function normalisation(
  positions: Float32Array,
  height: number,
  yawDegrees: number,
): Normalisation {
  const yaw = (yawDegrees * Math.PI) / 180;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]! * cos + positions[i + 2]! * sin;
    const z = -positions[i]! * sin + positions[i + 2]! * cos;
    const y = positions[i + 1]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const extent = maxY - minY;
  if (!(extent > 1e-6)) throw new Error('glTF model has no height');
  const scale = height / extent;
  return {
    scale,
    offset: new Vector3(-((minX + maxX) / 2) * scale, -minY * scale, -((minZ + maxZ) / 2) * scale),
    yaw,
  };
}

export function applyNormalisation(n: Normalisation, p: Vector3): Vector3 {
  const cos = Math.cos(n.yaw);
  const sin = Math.sin(n.yaw);
  const x = p.x * cos + p.z * sin;
  const z = -p.x * sin + p.z * cos;
  return p.set(x * n.scale + n.offset.x, p.y * n.scale + n.offset.y, z * n.scale + n.offset.z);
}

function applyNormalNormalisation(n: Normalisation, v: Vector3): Vector3 {
  const cos = Math.cos(n.yaw);
  const sin = Math.sin(n.yaw);
  return v.set(v.x * cos + v.z * sin, v.y, -v.x * sin + v.z * cos).normalize();
}

/**
 * Body regions for the procedural clips, from a mesh standing at `height` with its feet at
 * y = 0: legs below the hips (split by side), arms beside the torso at shoulder height, the head
 * above the neck, torso for the rest.
 */
export function assignRoles(positions: Float32Array, height: number): Role[] {
  const roles: Role[] = [];
  let halfWidth = 0;
  for (let i = 0; i < positions.length; i += 3) {
    // Torso half-width from the mid-height band, where arms hang beside it.
    const y = positions[i + 1]! / height;
    if (y > 0.5 && y < 0.7) halfWidth = Math.max(halfWidth, Math.abs(positions[i]!));
  }
  const torsoHalf = Math.max(0.1 * height, Math.min(halfWidth, 0.22 * height) * 0.6);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]! / height;
    if (y < 0.46) roles.push(x < 0 ? 'legL' : 'legR');
    else if (y > 0.86 && Math.abs(x) < 0.16 * height) roles.push('head');
    else if (y > 0.4 && Math.abs(x) > torsoHalf) roles.push(x < 0 ? 'armL' : 'armR');
    else roles.push('torso');
  }
  return roles;
}

/** Hip and shoulder pivots measured from the role clusters (metres, at the model's own size). */
export function measurePivots(
  positions: Float32Array,
  roles: readonly Role[],
  height: number,
): Pivots {
  const sum = new Map<Role, { x: number; n: number }>();
  for (let v = 0; v < roles.length; v++) {
    const role = roles[v]!;
    const s = sum.get(role) ?? { x: 0, n: 0 };
    s.x += positions[v * 3]!;
    s.n++;
    sum.set(role, s);
  }
  const meanX = (role: Role, fallback: number): number => {
    const s = sum.get(role);
    return s && s.n > 0 ? s.x / s.n : fallback;
  };
  return {
    torso: [0, 0, 0],
    head: [0, 0, 0],
    legL: [meanX('legL', -0.07 * height), 0.44 * height, 0],
    legR: [meanX('legR', 0.07 * height), 0.44 * height, 0],
    armL: [meanX('armL', -0.19 * height) * 0.9, 0.8 * height, 0],
    armR: [meanX('armR', 0.19 * height) * 0.9, 0.8 * height, 0],
  };
}

function geometryFor(m: {
  positions: Float32Array;
  normals: Float32Array;
  colours: Float32Array;
  surf: Float32Array;
  indices: Uint32Array;
  source: Float32Array;
}): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.positions, 3));
  g.setAttribute('normal', new BufferAttribute(m.normals, 3));
  g.setAttribute('color', new BufferAttribute(m.colours, 3));
  g.setAttribute('surf', new BufferAttribute(m.surf, 2));
  // Index of each vertex in the full-resolution mesh, carried through every decimation step.
  g.setAttribute('source', new BufferAttribute(m.source, 1));
  g.setIndex(new BufferAttribute(m.indices, 1));
  return g;
}

/**
 * Welds vertices that share a position (glTF exporters duplicate them along UV seams and hard
 * edges, and the simplifier cannot collapse across a seam), averaging their normals and keeping
 * the first vertex's other attributes. Unreferenced vertices are dropped.
 */
export function weld(geometry: BufferGeometry): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const quantum = 1e4;
  const slot = new Map<string, number>();
  const remap = new Uint32Array(pos.count).fill(0xffffffff);
  const keep: number[] = [];
  const key = (i: number): string =>
    `${Math.round(pos.getX(i) * quantum)},${Math.round(pos.getY(i) * quantum)},${Math.round(pos.getZ(i) * quantum)}`;
  const indices = new Uint32Array(index.count);
  for (let t = 0; t < index.count; t++) {
    const v = index.getX(t);
    if (remap[v] === 0xffffffff) {
      const k = key(v);
      let s = slot.get(k);
      if (s === undefined) {
        s = keep.length;
        keep.push(v);
        slot.set(k, s);
      }
      remap[v] = s;
    }
    indices[t] = remap[v]!;
  }
  const out = new BufferGeometry();
  for (const name of Object.keys(geometry.attributes)) {
    const attribute = geometry.getAttribute(name);
    const size = attribute.itemSize;
    const array = new (attribute.array.constructor as new (n: number) => Float32Array)(
      keep.length * size,
    );
    keep.forEach((src, dst) => {
      for (let c = 0; c < size; c++) array[dst * size + c] = attribute.getComponent(src, c);
    });
    out.setAttribute(name, new BufferAttribute(array, size, attribute.normalized));
  }
  // Average the normals of the vertices that were merged.
  const normal = out.getAttribute('normal');
  if (normal) {
    const sum = new Float32Array(keep.length * 3);
    const src = geometry.getAttribute('normal');
    for (let v = 0; v < pos.count; v++) {
      const s = remap[v]!;
      if (s === 0xffffffff) continue;
      sum[s * 3] = sum[s * 3]! + src.getX(v);
      sum[s * 3 + 1] = sum[s * 3 + 1]! + src.getY(v);
      sum[s * 3 + 2] = sum[s * 3 + 2]! + src.getZ(v);
    }
    for (let s = 0; s < keep.length; s++) {
      const len = Math.hypot(sum[s * 3]!, sum[s * 3 + 1]!, sum[s * 3 + 2]!) || 1;
      normal.setXYZ(s, sum[s * 3]! / len, sum[s * 3 + 1]! / len, sum[s * 3 + 2]! / len);
    }
  }
  out.setIndex(new BufferAttribute(indices, 1));
  return out;
}

/**
 * Decimates to at most `triangles` triangles with meshopt, every vertex attribute carried
 * along. Collapses that would bend the shading cost more (the normals join the error metric);
 * a model of separate closed shells cannot always reach the target that way, so a topology-blind
 * simplification finishes the job.
 */
export async function decimate(
  geometry: BufferGeometry,
  triangles: number,
): Promise<BufferGeometry> {
  const index = geometry.getIndex()!;
  if (index.count / 3 <= triangles) return geometry;
  await MeshoptSimplifier.ready;
  const pos = geometry.getAttribute('position');
  const nrm = geometry.getAttribute('normal');
  const positions = new Float32Array(pos.count * 3);
  const normals = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    positions.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    normals.set([nrm.getX(i), nrm.getY(i), nrm.getZ(i)], i * 3);
  }
  const source = Uint32Array.from(index.array as ArrayLike<number>);
  const target = Math.max(3, Math.floor(triangles) * 3);
  let [indices] = MeshoptSimplifier.simplifyWithAttributes(
    source,
    positions,
    3,
    normals,
    3,
    [0.5, 0.5, 0.5],
    null,
    target,
    1,
  );
  if (indices.length > target) {
    [indices] = MeshoptSimplifier.simplifySloppy(source, positions, 3, null, target, 1);
  }
  const [remap, unique] = MeshoptSimplifier.compactMesh(indices);
  const out = new BufferGeometry();
  for (const name of Object.keys(geometry.attributes)) {
    const attribute = geometry.getAttribute(name);
    const size = attribute.itemSize;
    const array = new (attribute.array.constructor as new (n: number) => Float32Array)(
      unique * size,
    );
    for (let i = 0; i < remap.length; i++) {
      const dst = remap[i]!;
      if (dst === 0xffffffff) continue;
      for (let c = 0; c < size; c++) array[dst * size + c] = attribute.getComponent(i, c);
    }
    out.setAttribute(name, new BufferAttribute(array, size, attribute.normalized));
  }
  out.setIndex(new BufferAttribute(indices, 1));
  return out;
}

/** Turns a simplified geometry into UnitAsset arrays (positions normalised, no clips yet). */
function flatten(geometry: BufferGeometry, n: Normalisation) {
  const pos = geometry.getAttribute('position');
  const nrm = geometry.getAttribute('normal');
  const col = geometry.getAttribute('color');
  const surf = geometry.getAttribute('surf');
  const src = geometry.getAttribute('source');
  const count = pos.count;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colours = new Float32Array(count * 3);
  const surfOut = new Float32Array(count * 2);
  const source = new Uint32Array(count);
  const v = new Vector3();
  for (let i = 0; i < count; i++) {
    applyNormalisation(n, v.fromBufferAttribute(pos, i));
    positions.set([v.x, v.y, v.z], i * 3);
    applyNormalNormalisation(n, v.fromBufferAttribute(nrm, i));
    normals.set([v.x, v.y, v.z], i * 3);
    colours.set([col.getX(i), col.getY(i), col.getZ(i)], i * 3);
    surfOut.set([surf.getX(i), surf.getY(i)], i * 2);
    source[i] = src.getX(i);
  }
  const index = geometry.getIndex()!;
  const indices = new Uint16Array(index.count);
  for (let i = 0; i < index.count; i++) indices[i] = index.getX(i);
  return { positions, normals, colours, surf: surfOut, source, indices, count };
}

/** The four clip names, matched case-insensitively among the file's animations. */
export function findClips(animations: readonly AnimationClip[]): AnimationClip[] | null {
  const found: AnimationClip[] = [];
  for (const clip of CLIPS) {
    const match = animations.find((a) => a.name.toLowerCase() === clip.name);
    if (!match) return null;
    found.push(match);
  }
  return found;
}

/**
 * Bakes authored clips: poses the skeleton at each frame and reads the skinned position of the
 * `needed` source vertices. Normals keep their rest direction (the VAT carries them, but the
 * authored path does not re-derive them from the skin; a rest normal is close for small
 * rotations and the soldiers are lit from above).
 */
export function bakeAuthored(
  merged: Merged,
  animations: readonly AnimationClip[],
  needed: Uint32Array,
  n: Normalisation,
  normals: Float32Array,
  root: Object3D,
): { frames: Float32Array; frameNormals: Float32Array; frameCount: number; clips: ClipInfo[] } {
  const clipsFound = findClips(animations);
  if (!clipsFound) throw new Error('Authored clips need idle, walk, attack and die');
  const count = needed.length;
  const clips: ClipInfo[] = [];
  let frameCount = 0;
  for (const clip of CLIPS) {
    clips.push({ ...clip, start: frameCount });
    frameCount += clip.frames;
  }
  if (clips.length !== CLIP_COUNT) throw new Error('Clip table out of sync with CLIP_COUNT');

  const frames = new Float32Array(frameCount * count * 3);
  const frameNormals = new Float32Array(frameCount * count * 3);
  // The mixer runs on the imported scene root, so it binds every animated node whatever the
  // nesting (a skinned mesh inside a group while its armature is a sibling, rigid attachments
  // on bones) and one matrix update refreshes all of them.
  const skel = merged.skinned;
  if (skel.length === 0) throw new Error('Authored clips need a skinned mesh');
  const mixer = new AnimationMixer(root);
  const v = new Vector3();
  let row = 0;
  clips.forEach((info, clipId) => {
    const action = mixer.clipAction(clipsFound[clipId]!);
    action.play();
    action.paused = true;
    for (let f = 0; f < info.frames; f++) {
      const p = info.loop ? f / info.frames : f / (info.frames - 1);
      mixer.setTime(0);
      action.time = p * clipsFound[clipId]!.duration;
      mixer.update(0);
      root.updateMatrixWorld(true);
      for (const mesh of skel) mesh.skeleton.update();
      for (let i = 0; i < count; i++) {
        const src = needed[i]!;
        const mesh = merged.meshes[merged.sourceMesh[src]!]!;
        const o = (row * count + i) * 3;
        if ((mesh as SkinnedMesh).isSkinnedMesh) {
          (mesh as SkinnedMesh).getVertexPosition(merged.sourceVertex[src]!, v);
        } else {
          // A rigid mesh (a weapon or helmet on a bone) moves with its node: use the node's
          // current world matrix, not the rest position.
          v.fromBufferAttribute(mesh.geometry.getAttribute('position'), merged.sourceVertex[src]!);
        }
        v.applyMatrix4(mesh.matrixWorld);
        applyNormalisation(n, v);
        frames[o] = v.x;
        frames[o + 1] = v.y;
        frames[o + 2] = v.z;
        frameNormals[o] = normals[i * 3]!;
        frameNormals[o + 1] = normals[i * 3 + 1]!;
        frameNormals[o + 2] = normals[i * 3 + 2]!;
      }
      row++;
    }
    action.stop();
  });
  return { frames, frameNormals, frameCount, clips };
}

/** `bakeClips` takes pivots in 1.8 m units and multiplies them by its scale. */
function scalePivots(p: Pivots, scale: number): Pivots {
  return Object.fromEntries(
    Object.entries(p).map(([k, v]) => [k, [v[0] / scale, v[1] / scale, v[2] / scale]]),
  ) as unknown as Pivots;
}

/** The pure part of the import: a loaded scene and its animations to the three assets. */
export async function buildUnitSetFromScene(
  scene: Object3D,
  animations: readonly AnimationClip[],
  options: GlbUnitOptions = {},
): Promise<GlbUnitSet> {
  const height = options.height ?? 1.8;
  const budget = {
    l0: options.l0Triangles ?? DEFAULT_GLB_BUDGET.l0,
    l1: options.l1Triangles ?? DEFAULT_GLB_BUDGET.l1,
    proxy: options.proxyTriangles ?? DEFAULT_GLB_BUDGET.proxy,
  };
  const merged = mergeScene(scene);
  const n = normalisation(merged.positions, height, options.yawDegrees ?? 0);
  const source = Float32Array.from({ length: merged.positions.length / 3 }, (_, i) => i);
  const unwelded = geometryFor({ ...merged, source });
  const full = weld(unwelded);
  const sourceTriangles = merged.indices.length / 3;

  const g0 = await decimate(full, budget.l0);
  const g1 = await decimate(g0, budget.l1);
  const gp = await decimate(g1, budget.proxy);
  const flats = [g0, g1, gp].map((g) => flatten(g, n));
  for (const f of flats) {
    if (f.count > 65535) throw new Error('Too many vertices for 16-bit indices');
  }

  const authored = merged.skinned.length > 0 && findClips(animations) !== null;
  // Procedural clips need a rest mesh in its final place; authored ones sample the skeleton.
  const l0Flat = flats[0]!;
  const roles0 = assignRoles(l0Flat.positions, height);
  const scale = height / 1.8;
  const scaledPivots = scalePivots(measurePivots(l0Flat.positions, roles0, height), scale);

  const assets = flats.map((flat, level): UnitAsset => {
    let baked;
    if (authored) {
      baked = bakeAuthored(merged, animations, flat.source, n, flat.normals, scene);
    } else {
      const roles = level === 0 ? roles0 : assignRoles(flat.positions, height);
      const p =
        level === 0
          ? scaledPivots
          : scalePivots(measurePivots(flat.positions, roles, height), scale);
      baked = bakeClips(flat.positions, flat.normals, roles, scale, p);
    }
    return {
      vertexCount: flat.count,
      positions: flat.positions,
      normals: flat.normals,
      indices: flat.indices,
      colours: flat.colours,
      surf: flat.surf,
      ...baked,
    };
  });
  for (const g of [unwelded, full, g0, g1, gp]) g.dispose();
  const tri = (a: UnitAsset): number => a.indices.length / 3;
  return {
    l0: assets[0]!,
    l1: assets[1]!,
    proxy: assets[2]!,
    report: {
      sourceTriangles,
      triangles: { l0: tri(assets[0]!), l1: tri(assets[1]!), proxy: tri(assets[2]!) },
      clips: authored ? 'authored' : 'procedural',
      materials: merged.materials,
    },
  };
}

/** Loads a `.glb` and builds the unit assets. `data` is the file's bytes. */
export async function importGlbUnit(
  data: ArrayBuffer,
  options: GlbUnitOptions = {},
): Promise<GlbUnitSet> {
  const gltf = await new GLTFLoader().parseAsync(data, '');
  return buildUnitSetFromScene(gltf.scene, gltf.animations, options);
}
