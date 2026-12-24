// Splits a built (usually sheet-projected) GLB into rigid parts, one per bone of the humanoid-v1 rig, in the game's
// frame (facing -z, +x the unit's right, feet at y = 0, metres). See docs/art/rigged-cad-parts.md.
// Usage: node rig-split.mjs in.glb spec.json out.glb
// Spec: { "frameYaw": 180, "pivots": { bone: [x, y, z] }, "rules": [ { "bone": "head", "sided": false,
//   "y": [min, max], "ax": [min, max], "x": [min, max], "z": [min, max] } ] }   (game frame; first matching rule wins)
// Optional "parts": { meshName: boneName } sends every triangle of a CAD part (the mesh name build.mjs gives each exported part,
// which project-sheet.mjs keeps) to one bone, so a part never straddles a joint; other parts still go by rules.
// A rule with "sided": true names the bone with L (x < 0) or R (x >= 0): "uArm" becomes "uArmL" or "uArmR".
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';

// Same names, order and parents as the game's Warden skeleton (src/render/units/procedural/warden.ts), so its motions drive it.
export const HUMANOID_BONES = [
  ['hips', -1],
  ['spine', 0],
  ['chest', 1],
  ['head', 2],
  ['shield', 2],
  ['uArmL', 2],
  ['fArmL', 5],
  ['uArmR', 2],
  ['fArmR', 7],
  ['thighL', 0],
  ['shinL', 9],
  ['footL', 10],
  ['thighR', 0],
  ['shinR', 12],
  ['footR', 13],
];

const [inPath, specPath, outPath] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
// A spec with "bones" (name: { parent, pivot, motion }, parents first) makes a creature-v1 rig (docs/art/rigged-creatures.md)
// instead of humanoid-v1: same position rules, plus an optional "part" condition (mesh name) per rule, so a material that
// belongs wholly to the body is never cut by position.
// Two forms of "bones" are accepted: an array [[name, parentName | null], ...] (own skeleton such as hexapod-v1, pivots in spec.pivots,
// optional scene-level "rig" and "motion"), or an object { name: { parent, pivot, motion } } (creature-v1, per-bone motion).
const objectBones = spec.bones && !Array.isArray(spec.bones);
const BONES = Array.isArray(spec.bones)
  ? spec.bones.map(([n, parent]) => [n, parent ? spec.bones.findIndex((b) => b[0] === parent) : -1])
  : spec.bones
    ? Object.entries(spec.bones).map(([n, b]) => [
        n,
        b.parent ? Object.keys(spec.bones).indexOf(b.parent) : -1,
      ])
    : HUMANOID_BONES;
const io = new NodeIO();
const doc = await io.read(inPath);
const root = doc.getRoot();
const yaw = ((spec.frameYaw ?? 180) * Math.PI) / 180;
const cy = Math.cos(yaw),
  sy = Math.sin(yaw);

// Collect triangles in the game frame. Source node transforms are ignored (build.mjs output has none).
let minY = Infinity;
const tris = []; // {p: [9], n: [9], uv: [6]}
let material = null;
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    material ??= prim.getMaterial();
    const partName = mesh.getName();
    const P = prim.getAttribute('POSITION').getArray();
    const N = prim.getAttribute('NORMAL').getArray();
    const UV = prim.getAttribute('TEXCOORD_0')?.getArray();
    const idx = prim.getIndices()?.getArray();
    const count = idx ? idx.length / 3 : P.length / 9;
    for (let t = 0; t < count; t++) {
      const p = [],
        n = [],
        uv = [];
      for (let k = 0; k < 3; k++) {
        const i = idx ? idx[t * 3 + k] : t * 3 + k;
        const x = P[i * 3],
          y = P[i * 3 + 1],
          z = P[i * 3 + 2];
        p.push(x * cy + z * sy, y, -x * sy + z * cy);
        const nx = N[i * 3],
          ny = N[i * 3 + 1],
          nz = N[i * 3 + 2];
        n.push(nx * cy + nz * sy, ny, -nx * sy + nz * cy);
        if (UV) uv.push(UV[i * 2], UV[i * 2 + 1]);
        minY = Math.min(minY, y);
      }
      tris.push({ p, n, uv, part: partName });
    }
  }
}
for (const t of tris) for (let k = 0; k < 3; k++) t.p[k * 3 + 1] -= minY;

const pivots = objectBones
  ? Object.fromEntries(Object.entries(spec.bones).map(([n, b]) => [n, b.pivot]))
  : spec.pivots;
for (const [name] of BONES) if (!pivots[name]) throw new Error(`Spec has no pivot for ${name}`);
const inRange = (v, r) => !r || (v >= r[0] && v < r[1]);
const byBone = new Map(BONES.map(([n]) => [n, []]));
const counts = {};
for (const t of tris) {
  const cx = (t.p[0] + t.p[3] + t.p[6]) / 3,
    cyy = (t.p[1] + t.p[4] + t.p[7]) / 3,
    cz = (t.p[2] + t.p[5] + t.p[8]) / 3;
  // spec "parts": { meshName: boneName } sends every triangle of one CAD part to one bone, so a part is never cut at a joint.
  let bone = spec.parts?.[t.part] ?? null;
  if (bone && !byBone.has(bone)) throw new Error(`Spec "parts" names unknown bone ${bone}`);
  for (const r of bone ? [] : (spec.rules ?? [])) {
    if (
      (!r.part || [].concat(r.part).includes(t.part)) &&
      inRange(cyy, r.y) &&
      inRange(Math.abs(cx), r.ax) &&
      inRange(cx, r.x) &&
      inRange(cz, r.z)
    ) {
      bone = r.bone + (r.sided ? (cx < 0 ? 'L' : 'R') : '');
      break;
    }
  }
  bone ??= spec.default ?? 'chest';
  byBone.get(bone).push(t);
  counts[bone] = (counts[bone] ?? 0) + 1;
}

// Rebuild the scene as the bone hierarchy.
const scene = root.listScenes()[0];
for (const n of root.listNodes()) n.dispose();
for (const m of root.listMeshes()) m.dispose();
const buffer = root.listBuffers()[0];
const nodes = BONES.map(([name, parent]) => {
  const node = doc.createNode(name);
  const pv = pivots[name];
  const pp = parent >= 0 ? pivots[BONES[parent][0]] : [0, 0, 0];
  node.setTranslation([pv[0] - pp[0], pv[1] - pp[1], pv[2] - pp[2]]);
  return node;
});
BONES.forEach(([name, parent], i) => {
  if (parent >= 0) nodes[parent].addChild(nodes[i]);
  else scene.addChild(nodes[i]);
  const list = byBone.get(name);
  if (objectBones && spec.bones[name]?.motion)
    nodes[i].setExtras({ motion: spec.bones[name].motion });
  if (!list.length) return;
  const pv = pivots[name];
  const pos = new Float32Array(list.length * 9),
    nor = new Float32Array(list.length * 9),
    uvs = new Float32Array(list.length * 6);
  list.forEach((t, j) => {
    for (let k = 0; k < 3; k++) {
      pos[j * 9 + k * 3] = t.p[k * 3] - pv[0];
      pos[j * 9 + k * 3 + 1] = t.p[k * 3 + 1] - pv[1];
      pos[j * 9 + k * 3 + 2] = t.p[k * 3 + 2] - pv[2];
    }
    nor.set(t.n, j * 9);
    uvs.set(t.uv, j * 6);
  });
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buffer))
    .setAttribute(
      'TEXCOORD_0',
      doc.createAccessor().setType('VEC2').setArray(uvs).setBuffer(buffer),
    )
    .setMaterial(material);
  nodes[i].setMesh(doc.createMesh(name).addPrimitive(prim));
});
// drop accessors the old meshes left behind
for (const a of root.listAccessors())
  if (a.listParents().every((p) => p.propertyType === 'Root')) a.dispose();
scene.setExtras({
  rig: spec.rig ?? (objectBones ? 'creature-v1' : 'humanoid-v1'),
  ...(spec.motion ? { motion: spec.motion } : {}),
  height: Math.max(...tris.flatMap((t) => [t.p[1], t.p[4], t.p[7]])),
});
await io.write(outPath, doc);
console.log('rigged', outPath, JSON.stringify(counts));
