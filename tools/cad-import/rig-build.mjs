// Builds a rigged creature GLB straight from per-part STL exports: one node per bone, each part's mesh on its bone in
// bone-local space (no spatial guessing, unlike rig-split.mjs). Rig family `creature-v1`, see docs/art/rigged-creatures.md.
// Usage: node rig-build.mjs config.json out.glb
// Config: { "name", "rig": "creature-v1",
//   "bones": { name: { "parent": name|null, "pivot": [x,y,z] mm CAD frame, "motion": {...} } },   (parents listed before children)
//   "parts": [{ "file", "name", "bone", "color", "roughness", "metalness", "tris", "crease", "error", "texture", "tile", "seed" }] }
// CAD frame: Z up, +Y is the front, +X the unit's right, mm. Game frame: metres, Y up, facing -z, lowest point at y = 0.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { makeTexture } from './textures.mjs';
import { creaseNormals, hex, readStl, weld } from './mesh-utils.mjs';

const [cfgPath, outPath] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const base = dirname(resolve(cfgPath));
await MeshoptSimplifier.ready;

// CAD mm, Z up, +Y front -> metres, Y up, front at -z
const toGame = (x, y, z) => [x * 0.001, z * 0.001, -y * 0.001];

// First pass: load and simplify every part, find the lowest point so the feet stand on y = 0.
const loaded = cfg.parts.map((part) => {
  const raw = readStl(resolve(base, part.file));
  const m = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) m.set(toGame(raw[i], raw[i + 1], raw[i + 2]), i);
  const { verts, idx } = weld(m, 1e-5);
  const tris = idx.length / 3;
  let outIdx = idx;
  const target = Math.min(part.tris ?? tris, tris);
  if (target < tris) {
    const [s] = MeshoptSimplifier.simplify(idx, verts, 3, target * 3, part.error ?? 0.01, []);
    outIdx = s;
  }
  return { part, verts, outIdx, sourceTris: tris };
});
let minY = Infinity;
for (const l of loaded)
  for (let i = 1; i < l.verts.length; i += 3) minY = Math.min(minY, l.verts[i]);

const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene(cfg.name);
const pivotOf = (b) => {
  const p = toGame(...cfg.bones[b].pivot);
  return [p[0], p[1] - minY, p[2]];
};
const nodes = {};
for (const [name, bone] of Object.entries(cfg.bones)) {
  const pv = pivotOf(name);
  const pp = bone.parent ? pivotOf(bone.parent) : [0, 0, 0];
  const node = doc.createNode(name).setTranslation([pv[0] - pp[0], pv[1] - pp[1], pv[2] - pp[2]]);
  if (bone.motion) node.setExtras({ motion: bone.motion });
  nodes[name] = node;
  if (bone.parent) nodes[bone.parent].addChild(node);
  else scene.addChild(node);
}
const report = [];
const mats = new Map();
for (const { part, verts, outIdx, sourceTris } of loaded) {
  const pv = pivotOf(part.bone);
  const shifted = new Float32Array(verts.length);
  for (let i = 0; i < verts.length; i += 3) {
    shifted[i] = verts[i] - pv[0];
    shifted[i + 1] = verts[i + 1] - minY - pv[1];
    shifted[i + 2] = verts[i + 2] - pv[2];
  }
  const { P, N } = creaseNormals(shifted, outIdx, part.crease ?? 35);
  const tile = part.tile ?? 2;
  const UV = new Float32Array((P.length / 3) * 2);
  for (let t = 0; t < P.length / 9; t++) {
    const nx = Math.abs(N[t * 9] + N[t * 9 + 3] + N[t * 9 + 6]),
      ny = Math.abs(N[t * 9 + 1] + N[t * 9 + 4] + N[t * 9 + 7]),
      nz = Math.abs(N[t * 9 + 2] + N[t * 9 + 5] + N[t * 9 + 8]);
    for (let k = 0; k < 3; k++) {
      const o = (t * 3 + k) * 3;
      // world-ish position so the texture does not slide between parts: bone-local plus the pivot
      const x = P[o] + pv[0],
        y = P[o + 1] + pv[1],
        z = P[o + 2] + pv[2];
      const [u, v] = nx >= ny && nx >= nz ? [z, y] : nz >= ny ? [x, y] : [x, z];
      UV[(t * 3 + k) * 2] = u / tile;
      UV[(t * 3 + k) * 2 + 1] = -v / tile;
    }
  }
  const key = JSON.stringify([
    part.color,
    part.roughness,
    part.metalness,
    part.texture,
    part.seed,
    part.emissive,
  ]);
  let mat = mats.get(key);
  if (!mat) {
    mat = doc
      .createMaterial(part.name)
      .setBaseColorFactor(part.texture ? [1, 1, 1, 1] : hex(part.color))
      .setRoughnessFactor(part.roughness ?? 0.8)
      .setMetallicFactor(part.metalness ?? 0)
      .setExtras({ team: !!part.team });
    if (part.emissive) mat.setEmissiveFactor(hex(part.emissive).slice(0, 3));
    if (part.texture) {
      const rgb = [1, 3, 5].map((i) => parseInt(part.color.slice(i, i + 2), 16));
      const tex = makeTexture(part.texture, rgb, 512, part.seed ?? 7);
      mat.setBaseColorTexture(
        doc
          .createTexture(part.name + '-albedo')
          .setImage(tex.albedo)
          .setMimeType('image/png'),
      );
      mat.setNormalTexture(
        doc
          .createTexture(part.name + '-normal')
          .setImage(tex.normal)
          .setMimeType('image/png'),
      );
    }
    mats.set(key, mat);
  }
  const prim = doc
    .createPrimitive()
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(UV).setBuffer(buf))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(N).setBuffer(buf))
    .setMaterial(mat);
  const mesh = doc.createMesh(part.name).addPrimitive(prim);
  // several parts may share a bone: give each its own child node under the bone
  nodes[part.bone].addChild(doc.createNode(part.name + '-mesh').setMesh(mesh));
  report.push({ part: part.name, bone: part.bone, sourceTris, outTris: outIdx.length / 3 });
}
let height = 0;
for (const l of loaded)
  for (let i = 1; i < l.verts.length; i += 3) height = Math.max(height, l.verts[i] - minY);
scene.setExtras({ rig: cfg.rig ?? 'creature-v1', height });
await new NodeIO().write(outPath, doc);
const total = report.reduce((a, r) => a + r.outTris, 0);
console.log(JSON.stringify({ name: cfg.name, total, height, parts: report }));
