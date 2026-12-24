// Projects a turnaround sheet onto a rigged creature GLB (made by rig-build.mjs) without breaking the rig.
//   node project-rig.mjs rig.glb sheet.png out.glb config.json
// The rest-pose bone meshes are flattened into one temporary model (turned 180 degrees so the front is +Z, which
// project-sheet.mjs expects), the sheet is projected onto it, and the resulting per-triangle UVs are copied back onto
// the bone-local meshes. Bones, hierarchy, extras and triangle order are untouched, so motion plays as before and the
// texture rides on the parts.
// config: { ground: 486, titleBand: 0, groups: {regex: swatchName}, swatches: {name: [x,y,w,h]}, flat: [names],
//           keep: [regex of material names that stay flat-coloured], bbox: {front|side|back: {l,r,t,b}} overrides in sheet px, projection: {project-sheet overrides}, scale: 1 }
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { Document, NodeIO } from '@gltf-transform/core';

const [rigPath, sheetPath, outPath, cfgPath] = process.argv.slice(2);
const here = dirname(new URL(import.meta.url).pathname);
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const work = resolve(tmpdir(), 'project-rig-' + process.pid);
mkdirSync(work, { recursive: true });

const io = new NodeIO();
const src = await io.read(rigPath);

// ---- flatten rest pose into a model facing +Z (rotate 180 degrees about Y)
const flat = new Document();
const buf = flat.createBuffer();
const fmesh = flat.createMesh('flat');
const fmats = new Map();
const groupOf = (name) => {
  for (const [re, g] of Object.entries(cfg.groups ?? {})) if (new RegExp(re).test(name)) return g;
  return name;
};
const srcPrims = [];
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const M = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION').getArray();
    const N = prim.getAttribute('NORMAL').getArray();
    if (prim.getIndices()) throw new Error('expected non-indexed primitives from rig-build');
    const p2 = new Float32Array(P.length);
    const n2 = new Float32Array(N.length);
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i],
        y = P[i + 1],
        z = P[i + 2];
      const wx = M[0] * x + M[4] * y + M[8] * z + M[12];
      const wy = M[1] * x + M[5] * y + M[9] * z + M[13];
      const wz = M[2] * x + M[6] * y + M[10] * z + M[14];
      p2[i] = -wx;
      p2[i + 1] = wy;
      p2[i + 2] = -wz;
      const nx = N[i],
        ny = N[i + 1],
        nz = N[i + 2];
      const ax = M[0] * nx + M[4] * ny + M[8] * nz;
      const ay = M[1] * nx + M[5] * ny + M[9] * nz;
      const az = M[2] * nx + M[6] * ny + M[10] * nz;
      const l = Math.hypot(ax, ay, az) || 1;
      n2[i] = -ax / l;
      n2[i + 1] = ay / l;
      n2[i + 2] = -az / l;
    }
    const g = groupOf(prim.getMaterial()?.getName() ?? '');
    if (!fmats.has(g)) fmats.set(g, flat.createMaterial(g));
    const fp = flat
      .createPrimitive()
      .setMaterial(fmats.get(g))
      .setAttribute('POSITION', flat.createAccessor().setType('VEC3').setArray(p2).setBuffer(buf))
      .setAttribute('NORMAL', flat.createAccessor().setType('VEC3').setArray(n2).setBuffer(buf))
      .setAttribute(
        'TEXCOORD_0',
        flat
          .createAccessor()
          .setType('VEC2')
          .setArray(new Float32Array((P.length / 3) * 2))
          .setBuffer(buf),
      );
    fmesh.addPrimitive(fp);
    srcPrims.push(prim);
  }
}
if (flat.getRoot().listScenes().length === 0)
  flat.createScene('s').addChild(flat.createNode('n').setMesh(fmesh));
const flatPath = resolve(work, 'flat.glb');
await io.write(flatPath, flat);

// ---- extents (mm)
const mn = [1e9, 1e9, 1e9],
  mx = [-1e9, -1e9, -1e9];
for (const p of fmesh.listPrimitives()) {
  const P = p.getAttribute('POSITION').getArray();
  for (let i = 0; i < P.length; i += 3)
    for (let j = 0; j < 3; j++) {
      mn[j] = Math.min(mn[j], P[i + j] * 1000);
      mx[j] = Math.max(mx[j], P[i + j] * 1000);
    }
}

// ---- calibrate panels from the drawing
const bb = JSON.parse(
  execFileSync('python3', [
    resolve(here, 'panel-bbox.py'),
    sheetPath,
    '40',
    '10',
    String(cfg.titleBand ?? 0),
  ]).toString(),
);
for (const k of Object.keys(cfg.bbox ?? {})) bb[k] = { ...bb[k], ...cfg.bbox[k] };
const H = mx[1] - mn[1];
const sc = cfg.scale ?? (bb.front.b - bb.front.t) / H;
const xc = (mx[0] + mn[0]) / 2,
  zc = (mx[2] + mn[2]) / 2;
const mid = (b) => (b.l + b.r) / 2;
const pw = 768;
const proj = {
  front: { cx: mid(bb.front) - xc * sc, gy: bb.front.b + mn[1] * sc, sx: sc, sy: sc },
  back: { cx: mid(bb.back) + xc * sc, gy: bb.back.b + mn[1] * sc - 512, sx: sc, sy: sc },
  // the side drawings face left, so the figure's front (+Z) is on the left
  side: { cx: pw + mid(bb.side) + zc * sc, gy: bb.side.b + mn[1] * sc, sx: sc, sy: sc, dir: -1 },
  visibility: true,
  baseH: 1024,
  swatchScale: 0.045,
  visEps: 0.03,
  mirrorFar: true,
  roughness: 0.85,
  swatches: cfg.swatches,
  flat: cfg.flat ?? [],
  ...cfg.projection,
};
writeFileSync(resolve(work, 'projection.json'), JSON.stringify(proj, null, 1));
const prepared = resolve(work, 'prepared.jpg');
const swatched = resolve(work, 'swatched.jpg');
execFileSync('python3', [
  resolve(here, 'prep-sheet.py'),
  sheetPath,
  prepared,
  String(cfg.ground ?? 486),
]);
execFileSync('python3', [
  resolve(here, 'add-swatches.py'),
  prepared,
  swatched,
  resolve(work, 'projection.json'),
]);
const projected = resolve(work, 'projected.glb');
execFileSync(
  'node',
  [
    resolve(here, 'project-sheet.mjs'),
    flatPath,
    swatched,
    projected,
    resolve(work, 'projection.json'),
  ],
  {
    stdio: 'inherit',
  },
);

// ---- copy UVs back
const pdoc = await io.read(projected);
const pprims = pdoc.getRoot().listMeshes()[0].listPrimitives();
if (pprims.length !== srcPrims.length) throw new Error('primitive count changed');
const ptex = pdoc.getRoot().listMaterials()[0].getBaseColorTexture();
const mat = src
  .createMaterial('sheet')
  .setRoughnessFactor(cfg.roughness ?? 0.85)
  .setMetallicFactor(0)
  .setBaseColorTexture(
    src.createTexture('sheet-albedo').setImage(ptex.getImage()).setMimeType('image/jpeg'),
  );
const keepRes = (cfg.keep ?? []).map((r) => new RegExp(r));
const keptMats = new Set();
srcPrims.forEach((prim, i) => {
  const mname = prim.getMaterial()?.getName() ?? '';
  if (keepRes.some((re) => re.test(mname))) {
    keptMats.add(prim.getMaterial());
    return; // keeps its flat colour
  }
  const uv = pprims[i].getAttribute('TEXCOORD_0').getArray();
  prim.getAttribute('TEXCOORD_0').setArray(uv);
  prim.setMaterial(mat);
});
for (const m of src.getRoot().listMaterials()) if (m !== mat && !keptMats.has(m)) m.dispose();
await io.write(resolve(outPath), src);
console.log(
  'projected rig',
  outPath,
  'scale px/mm',
  sc.toFixed(4),
  'model mm',
  mn.map(Math.round),
  mx.map(Math.round),
);
