// Projects a turnaround sheet onto a built GLB, so a CAD mesh carries the detail drawn in the reference art.
// Usage: node project-sheet.mjs in.glb sheet.jpg out.glb [config.json]
// Config (all optional): { "front": {"cx":380,"gy":485,"sx":0.26,"sy":0.311}, "side": {"cx":1115,...}, "back": {...}, "roughness":0.8 }
// Panels are the four quarters of the sheet: front top-left, side top-right, back bottom-left. Pixels per mm.
// Each triangle is assigned to the panel its normal faces most (front/back along Z, sides along X, tops use the front).
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';

const [inPath, sheetPath, outPath, cfgPath] = process.argv.slice(2);
const cfg = cfgPath ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {};
const sheet = readFileSync(sheetPath);
// sheet size from the JPEG header
function jpegSize(b) {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('no size');
}
const [SW, SH] = jpegSize(sheet);
const PH = SH / 2;
const front = { cx: 380, gy: 485, sx: 0.26, sy: 0.311, ...cfg.front };
const side = { cx: 1150, gy: 485, sx: 0.2, sy: 0.311, ...cfg.side };
const back = { cx: 380, gy: 485, sx: 0.26, sy: 0.311, ...cfg.back };

const io = new NodeIO();
const doc = await io.read(inPath);
const root = doc.getRoot();
const mat = doc
  .createMaterial('sheet')
  .setRoughnessFactor(cfg.roughness ?? 0.85)
  .setMetallicFactor(0)
  .setBaseColorTexture(doc.createTexture('sheet-albedo').setImage(sheet).setMimeType('image/jpeg'));
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION').getArray();
    const N = prim.getAttribute('NORMAL').getArray();
    const UV = new Float32Array((P.length / 3) * 2);
    for (let t = 0; t < P.length / 9; t++) {
      let nx = 0,
        ny = 0,
        nz = 0;
      for (let k = 0; k < 3; k++) {
        nx += N[t * 9 + k * 3];
        ny += N[t * 9 + k * 3 + 1];
        nz += N[t * 9 + k * 3 + 2];
      }
      const ax = Math.abs(nx),
        az = Math.abs(nz);
      // decide the panel once per triangle, so a triangle never straddles two panels
      let zAvg = 0,
        yAvg = 0;
      for (let k = 0; k < 3; k++) {
        zAvg += (P[t * 9 + k * 3 + 2] * 1000) / 3;
        yAvg += (P[t * 9 + k * 3 + 1] * 1000) / 3;
      }
      for (let k = 0; k < 3; k++) {
        const o = (t * 3 + k) * 3;
        const X = P[o] * 1000,
          Y = P[o + 1] * 1000,
          Z = P[o + 2] * 1000; // mm, GLB axes: +Z is the figure's front
        let u, v;
        if (ax > az && ax > Math.abs(ny)) {
          if (nx < 0 && cfg.negXBelow !== undefined && yAvg < cfg.negXBelow) {
            // the far gable is never drawn: reuse the plain back wall below the eaves
            u = back.cx + Z * back.sx;
            v = PH + back.gy - Y * back.sy;
          } else {
            u = side.cx + (side.dir ?? 1) * Z * side.sx;
            v = side.gy - Y * side.sy;
          }
        } else if (nz < 0 && az >= Math.abs(ny) * 0.7) {
          u = back.cx - X * back.sx;
          v = PH + back.gy - Y * back.sy;
        } else if (ny > 0.6 * Math.hypot(nx, ny, nz) && zAvg < -60) {
          // tops behind the centre line read from the back panel
          u = back.cx - X * back.sx;
          v = PH + back.gy - Y * back.sy;
        } else {
          u = front.cx + X * front.sx;
          v = front.gy - Y * front.sy;
        }
        UV[(t * 3 + k) * 2] = Math.min(Math.max(u, 2), SW - 2) / SW;
        UV[(t * 3 + k) * 2 + 1] = Math.min(Math.max(v, 2), SH - 2) / SH;
      }
    }
    prim.getAttribute('TEXCOORD_0').setArray(UV);
    prim.setMaterial(mat);
  }
}
for (const m of root.listMaterials()) if (m !== mat) m.dispose();
for (const t of root.listTextures())
  if (t.getURI() !== 'sheet-albedo' && t.getName() !== 'sheet-albedo') t.dispose();
await io.write(outPath, doc);
console.log('projected', outPath);
