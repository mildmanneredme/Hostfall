// Projects a turnaround sheet onto a built GLB, so a CAD mesh carries the detail drawn in the reference art.
// Usage: node project-sheet.mjs in.glb sheet.jpg out.glb [config.json]
// Config (all optional): { "front": {"cx":380,"gy":485,"sx":0.26,"sy":0.311}, "side": {"cx":1115,...}, "back": {...}, "roughness":0.8 }
// Panels are the four quarters of the sheet: front top-left, side top-right, back bottom-left. Pixels per mm.
// Each triangle is assigned to the panel its normal faces most (front/back along Z, sides along X, tops use the front).
// With "visibility": true the choice is stricter: a triangle takes a panel only if it faces that panel and is not hidden behind
// other geometry (an orthographic depth map per panel). Everything else (tops, undersides, hidden or grazing faces) reads from
// a swatch cell instead, so drawn detail never smears across surfaces the drawing does not show. Swatches are sampled from the
// sheet by add-swatches.py, which appends a strip of 128 px cells below the sheet: config "swatches": {material: [x,y,w,h]},
// "noSideMats": materials that never use the side panel, "noSide": never use the side panel (a sheet whose side view is a three-quarter view), "baseH": original sheet height, "swatchScale": px per mm, "mirrorFar": reuse the side panel on the far side, "visEps": metres.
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
const PH = (cfg.baseH ?? SH) / 2;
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

const vis = cfg.visibility === true;
const swNames = Object.keys(cfg.swatches ?? {});
const CELL = 128;
const R = 1024;
const sideViewer = (side.dir ?? 1) === -1 ? 1 : -1; // which X the side panel was drawn from
const matBox = new Map();
const flatSet = new Set(cfg.flat ?? []);
const slope = cfg.slopeMaps ?? {};
let seen = null; // per primitive: Uint8Array of chosen panel per triangle: 0 front 1 back 2 side 3 swatch
if (vis) {
  const views = {
    front: (x, y, z) => [x, y, z],
    back: (x, y, z) => [-x, y, -z],
    side: (x, y, z) => [z * -sideViewer, y, sideViewer * x],
    far: (x, y, z) => [z * sideViewer, y, -sideViewer * x],
  };
  const nrm = {
    front: [0, 0, 1],
    back: [0, 0, -1],
    side: [sideViewer, 0, 0],
    far: [-sideViewer, 0, 0],
  };
  const prims = [];
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prims.push(prim);
  const depth = {};
  const ext = {};
  for (const k of Object.keys(views)) {
    let a = 1e9,
      b = -1e9,
      c = 1e9,
      d = -1e9;
    for (const prim of prims) {
      const P = prim.getAttribute('POSITION').getArray();
      for (let i = 0; i < P.length; i += 3) {
        const [u, v] = views[k](P[i], P[i + 1], P[i + 2]);
        a = Math.min(a, u);
        b = Math.max(b, u);
        c = Math.min(c, v);
        d = Math.max(d, v);
      }
    }
    const buf = new Float32Array(R * R).fill(-1e9);
    const sc = (R - 2) / Math.max(b - a, d - c);
    ext[k] = { a, c, sc };
    for (const prim of prims) {
      const P = prim.getAttribute('POSITION').getArray();
      for (let t = 0; t < P.length / 9; t++) {
        const q = [0, 1, 2].map((j) => {
          const [u, v, w] = views[k](P[t * 9 + j * 3], P[t * 9 + j * 3 + 1], P[t * 9 + j * 3 + 2]);
          return [(u - a) * sc + 1, (v - c) * sc + 1, w];
        });
        const minx = Math.max(0, Math.floor(Math.min(q[0][0], q[1][0], q[2][0]))),
          maxx = Math.min(R - 1, Math.ceil(Math.max(q[0][0], q[1][0], q[2][0]))),
          miny = Math.max(0, Math.floor(Math.min(q[0][1], q[1][1], q[2][1]))),
          maxy = Math.min(R - 1, Math.ceil(Math.max(q[0][1], q[1][1], q[2][1])));
        const den =
          (q[1][1] - q[2][1]) * (q[0][0] - q[2][0]) + (q[2][0] - q[1][0]) * (q[0][1] - q[2][1]);
        if (Math.abs(den) < 1e-9) continue;
        for (let y = miny; y <= maxy; y++)
          for (let x = minx; x <= maxx; x++) {
            const px = x + 0.5,
              py = y + 0.5;
            const l0 =
              ((q[1][1] - q[2][1]) * (px - q[2][0]) + (q[2][0] - q[1][0]) * (py - q[2][1])) / den;
            const l1 =
              ((q[2][1] - q[0][1]) * (px - q[2][0]) + (q[0][0] - q[2][0]) * (py - q[2][1])) / den;
            const l2 = 1 - l0 - l1;
            if (l0 < -0.001 || l1 < -0.001 || l2 < -0.001) continue;
            const z = l0 * q[0][2] + l1 * q[1][2] + l2 * q[2][2];
            if (z > buf[y * R + x]) buf[y * R + x] = z;
          }
      }
    }
    depth[k] = buf;
  }
  const eps = cfg.visEps ?? 0.03;
  const minDot = cfg.minDot ?? 0.5;
  seen = new Map();
  for (const prim of prims) {
    const n = prim.getMaterial()?.getName() ?? '';
    const P = prim.getAttribute('POSITION').getArray();
    const bb = matBox.get(n) ?? { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
    for (let i = 0; i < P.length; i += 3)
      for (let j = 0; j < 3; j++) {
        bb.min[j] = Math.min(bb.min[j], P[i + j]);
        bb.max[j] = Math.max(bb.max[j], P[i + j]);
      }
    matBox.set(n, bb);
  }
  for (const prim of prims) {
    const P = prim.getAttribute('POSITION').getArray();
    const N = prim.getAttribute('NORMAL').getArray();
    const out = new Uint8Array(P.length / 9);
    for (let t = 0; t < out.length; t++) {
      let nx = 0,
        ny = 0,
        nz = 0,
        cx = 0,
        cy = 0,
        cz = 0;
      for (let k = 0; k < 3; k++) {
        nx += N[t * 9 + k * 3];
        ny += N[t * 9 + k * 3 + 1];
        nz += N[t * 9 + k * 3 + 2];
        cx += P[t * 9 + k * 3] / 3;
        cy += P[t * 9 + k * 3 + 1] / 3;
        cz += P[t * 9 + k * 3 + 2] / 3;
      }
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      let best = 3,
        bestDot = minDot;
      if (ny < 0.55 && ny > -0.55 && !flatSet.has(prim.getMaterial()?.getName() ?? '')) {
        const names = ['front', 'back', 'side', 'far'];
        for (let i = 0; i < 4; i++) {
          const k = names[i];
          if (
            (k === 'side' || k === 'far') &&
            (cfg.noSide || (cfg.noSideMats ?? []).includes(prim.getMaterial()?.getName() ?? ''))
          )
            continue;
          if (k === 'far' && (!cfg.mirrorFar || cy * 1000 < (cfg.mirrorFarAbove ?? -1e9))) continue;
          const dot = nx * nrm[k][0] + ny * nrm[k][1] + nz * nrm[k][2];
          if (dot <= bestDot) continue;
          // a big triangle can have a thin strap or bow in front of its centre: sample 7 points, most must be visible
          let ok = 0;
          for (let sIdx = 0; sIdx < 7; sIdx++) {
            let sx = cx,
              sy = cy,
              sz = cz;
            if (sIdx > 0) {
              const j = (sIdx - 1) % 3,
                m = sIdx <= 3 ? 0.45 : 0.0;
              const j2 = (j + 1) % 3;
              const px = P[t * 9 + j * 3],
                py = P[t * 9 + j * 3 + 1],
                pz = P[t * 9 + j * 3 + 2];
              const qx = P[t * 9 + j2 * 3],
                qy = P[t * 9 + j2 * 3 + 1],
                qz = P[t * 9 + j2 * 3 + 2];
              // 1-3: toward each vertex; 4-6: edge midpoints pulled toward the centre
              if (m > 0) {
                sx = cx + (px - cx) * m;
                sy = cy + (py - cy) * m;
                sz = cz + (pz - cz) * m;
              } else {
                sx = cx + ((px + qx) / 2 - cx) * 0.45;
                sy = cy + ((py + qy) / 2 - cy) * 0.45;
                sz = cz + ((pz + qz) / 2 - cz) * 0.45;
              }
            }
            const [u, v, w] = views[k](sx, sy, sz);
            const x = Math.min(R - 1, Math.max(0, Math.floor((u - ext[k].a) * ext[k].sc + 1)));
            const y = Math.min(R - 1, Math.max(0, Math.floor((v - ext[k].c) * ext[k].sc + 1)));
            if (w >= depth[k][y * R + x] - eps) ok++;
          }
          if (ok < (cfg.visMin ?? 4)) continue;
          best = i === 3 ? 2 : i;
          bestDot = dot;
        }
      }
      out[t] = best;
    }
    seen.set(prim, out);
  }
}
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const matName = prim.getMaterial()?.getName() ?? '';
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
      if (vis) {
        const choice = seen.get(prim)[t];
        if (choice === 3) {
          // swatch: a patch of the sheet's own material, mapped planar and identical for every triangle of the material,
          // so neighbouring triangles join without seams
          const cell = swNames.indexOf(matName);
          if (cell < 0) throw new Error(`No swatch for material "${matName}"`);
          const bb = matBox.get(matName);
          const sm = slope[matName];
          if (sm && ny > 1.65 && Math.abs(nz) > 0.15) {
            // a sloped roof reads from the drawing of its slope, so seams and ridges survive
            const r = nz > 0 ? sm.front : sm.back;
            const zr = (bb.max[2] + bb.min[2]) / 2;
            const ze = nz > 0 ? bb.max[2] : bb.min[2];
            for (let k = 0; k < 3; k++) {
              const o = t * 9 + k * 3;
              const fu = (P[o] - bb.min[0]) / (bb.max[0] - bb.min[0]);
              const fv = (P[o + 2] - zr) / (ze - zr);
              UV[(t * 3 + k) * 2] = (r[0] + Math.min(1, Math.max(0, fu)) * (r[2] - r[0])) / SW;
              UV[(t * 3 + k) * 2 + 1] = (r[1] + Math.min(1, Math.max(0, fv)) * (r[3] - r[1])) / SH;
            }
            continue;
          }
          const useXZ = Math.abs(ny) >= Math.abs(nx) && Math.abs(ny) >= Math.abs(nz);
          const sideX = !useXZ && Math.abs(nx) > Math.abs(nz);
          const ai = useXZ || !sideX ? 0 : 2; // horizontal axis
          const bi = useXZ ? 2 : 1; // vertical axis
          const ha = (bb.max[ai] - bb.min[ai]) * 500,
            hb = (bb.max[bi] - bb.min[bi]) * 500;
          const sc = Math.min(cfg.swatchScale ?? 0.05, 54 / Math.max(ha, hb, 1));
          const ma = (bb.max[ai] + bb.min[ai]) / 2,
            mb = (bb.max[bi] + bb.min[bi]) / 2;
          for (let k = 0; k < 3; k++) {
            const o = t * 9 + k * 3;
            const ua = (P[o + ai] - ma) * 1000 * sc;
            const ub = (P[o + bi] - mb) * 1000 * sc;
            UV[(t * 3 + k) * 2] = (cell * CELL + CELL / 2 + ua) / SW;
            UV[(t * 3 + k) * 2 + 1] = ((cfg.baseH ?? SH) + CELL / 2 - ub) / SH;
          }
          continue;
        }
      }
      for (let k = 0; k < 3; k++) {
        const o = (t * 3 + k) * 3;
        const X = P[o] * 1000,
          Y = P[o + 1] * 1000,
          Z = P[o + 2] * 1000; // mm, GLB axes: +Z is the figure's front
        let u, v;
        const pick = vis ? seen.get(prim)[t] : -1;
        if (vis ? pick === 2 : ax > az && ax > Math.abs(ny)) {
          if (!vis && nx < 0 && cfg.negXBelow !== undefined && yAvg < cfg.negXBelow) {
            // the far gable is never drawn: reuse the plain back wall below the eaves
            u = back.cx + Z * back.sx;
            v = PH + back.gy - Y * back.sy;
          } else {
            u = side.cx + (side.dir ?? 1) * Z * side.sx;
            v = side.gy - Y * side.sy;
          }
        } else if (vis ? pick === 1 : nz < 0 && az >= Math.abs(ny) * 0.7) {
          u = back.cx - X * back.sx;
          v = PH + back.gy - Y * back.sy;
        } else if (!vis && ny > 0.6 * Math.hypot(nx, ny, nz) && zAvg < -60) {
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
