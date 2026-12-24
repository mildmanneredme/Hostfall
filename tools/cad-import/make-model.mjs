// One command from a 3D Builds project to a sheet-projected game GLB.
//   CAD=/path/to/cad node make-model.mjs art-src/cad/halden-watchtower out.glb [--no-project]
// model.json in the project folder: { sheet, parts: [{name,color,roughness,metalness,tris,crease,lift}], swatches, flat,
//   projection: {...overrides for project-sheet.mjs}, sideDir, ground, titleBand }
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';

const [dirArg, outArg, ...flags] = process.argv.slice(2);
const dir = resolve(dirArg);
const out = resolve(outArg);
const here = dirname(new URL(import.meta.url).pathname);
const cad = process.env.CAD;
if (!cad) throw new Error('set CAD to the cad wrapper script');
const model = JSON.parse(readFileSync(resolve(dir, 'model.json'), 'utf8'));
const tmp = resolve(dir, 'build');
mkdirSync(tmp, { recursive: true });

if (!flags.includes('--skip-stl')) {
  for (const p of model.parts) {
    execFileSync(cad, [dir, '--stl', resolve(tmp, p.name + '.stl'), '--body', p.name], {
      stdio: 'pipe',
    });
  }
}
const cfg = {
  name: model.name ?? 'model',
  parts: model.parts.map((p) => ({ file: p.name + '.stl', crease: 30, error: 0.1, ...p })),
};
writeFileSync(resolve(tmp, 'game-export-budget.json'), JSON.stringify(cfg, null, 1));
const budgetGlb = resolve(tmp, 'budget.glb');
const log = execFileSync('node', [
  resolve(here, 'build.mjs'),
  resolve(tmp, 'game-export-budget.json'),
  budgetGlb,
]).toString();
const rep = JSON.parse(log);
console.log('budget tris', rep.total, rep.parts.map((p) => `${p.part}:${p.outTris}`).join(' '));
if (flags.includes('--no-project')) {
  writeFileSync(out, readFileSync(budgetGlb));
  process.exit(0);
}

// extents of the built GLB (metres, Y up, +Z front)
const doc = await new NodeIO().read(budgetGlb);
const mn = [1e9, 1e9, 1e9],
  mx = [-1e9, -1e9, -1e9];
for (const mesh of doc.getRoot().listMeshes())
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION').getArray();
    for (let i = 0; i < P.length; i += 3)
      for (let j = 0; j < 3; j++) {
        mn[j] = Math.min(mn[j], P[i + j] * 1000);
        mx[j] = Math.max(mx[j], P[i + j] * 1000);
      }
  }
const sheet = resolve(here, '../..', model.sheet);
const bb = JSON.parse(
  execFileSync('python3', [
    resolve(here, 'panel-bbox.py'),
    sheet,
    '40',
    String(model.bboxMargin ?? 10),
    String(model.titleBand ?? 0),
  ]).toString(),
);
if (model.bbox) {
  for (const k of Object.keys(model.bbox)) bb[k] = { ...bb[k], ...model.bbox[k] };
  if (model.bbox.side) {
    bb.side.l -= 768;
    bb.side.r -= 768;
  }
}
const dir_ = model.sideDir ?? -1;
const H = mx[1] - mn[1];
const f = bb.front,
  s = bb.side,
  b = bb.back;
const sxF = (f.r - f.l) / (mx[0] - mn[0]);
const syF = (f.b - f.t) / H;
const sxB = (b.r - b.l) / (mx[0] - mn[0]);
const syB = (b.b - b.t) / H;
const sxS = (s.r - s.l) / (mx[2] - mn[2]);
const syS = (s.b - s.t) / H;
const pw = 768;
const proj = {
  front: { cx: f.l - mn[0] * sxF, gy: f.b + mn[1] * syF, sx: sxF, sy: syF },
  back: { cx: b.l + mx[0] * sxB, gy: b.b + mn[1] * syB - 512, sx: sxB, sy: syB },
  side:
    dir_ === -1
      ? { cx: pw + s.l + mx[2] * sxS, gy: s.b + mn[1] * syS, sx: sxS, sy: syS, dir: -1 }
      : { cx: pw + s.l - mn[2] * sxS, gy: s.b + mn[1] * syS, sx: sxS, sy: syS, dir: 1 },
  visibility: true,
  baseH: 1024,
  swatchScale: 0.045,
  visEps: 0.03,
  mirrorFar: true,
  roughness: 0.85,
  swatches: model.swatches,
  flat: model.flat ?? [],
  ...model.projection,
};
writeFileSync(resolve(tmp, 'sheet-projection.json'), JSON.stringify(proj, null, 1));
const prepared = resolve(tmp, 'sheet-prepared.jpg');
const withSw = resolve(tmp, 'sheet-swatched.jpg');
execFileSync('python3', [
  resolve(here, 'prep-sheet.py'),
  sheet,
  prepared,
  String(model.ground ?? 486),
]);
execFileSync('python3', [
  resolve(here, 'add-swatches.py'),
  prepared,
  withSw,
  resolve(tmp, 'sheet-projection.json'),
]);
const projected = model.motion ? resolve(tmp, 'projected.glb') : out;
execFileSync('node', [
  resolve(here, 'project-sheet.mjs'),
  budgetGlb,
  withSw,
  projected,
  resolve(tmp, 'sheet-projection.json'),
]);
if (model.motion)
  execFileSync('node', [resolve(here, 'animate.mjs'), projected, out, resolve(dir, 'model.json')], {
    stdio: 'inherit',
  });
console.log(
  'wrote',
  out,
  'bbox',
  JSON.stringify(bb),
  'model mm',
  mn.map(Math.round),
  mx.map(Math.round),
);
