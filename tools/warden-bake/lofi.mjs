// Builds the low-fi Warden straight from the Hyper3D export: decimates the 140k-triangle mesh to the
// game budget, unwraps it, and bakes normal, ambient occlusion and colour from the full mesh into
// textures. The result is one static GLB (the export's own pose, no rig).
//
//   node lofi.mjs --hi hyper3d.glb --sheet halden-wardens.png --out dir \
//        [--tris 800] [--flags Regularize,Prune] [--sliver 8] [--tpu 360] [--cage 0.06] [--reach 0.1]
//        [--split body:560,shield:130,hand:55] [--crease 50] [--viewpow 6] [--deshade 1]
//        [--smooth 3] [--webp 1] [--aosize 512]
//
// Cleaner version (lab version 13): `--split` decimates each hand and the shield on their own budgets
// (so fingers and the shield's rim survive), `--crease` keeps hard edges, `--viewpow` and `--smooth`
// reduce the colour smear between sheet views, `--deshade` divides the sheet's own lighting and
// contact shadows out of the colour, and `--webp` / `--aosize` shrink the textures.
//
// Writes `warden-lofi.glb` plus the three maps as PNG/JPEG for inspection.
//   1. The export is welded (UVs and skin dropped) and given smooth normals.
//   2. Colour is projected onto its vertices from the approved reference sheet (front, back and the
//      right side; the left is mirrored), with visibility rays so hidden surfaces do not pick up the
//      wrong panel.
//   3. meshoptimizer decimates it to the triangle target; xatlas unwraps the result into one atlas.
//   4. Each atlas texel casts a ray along the low normal back onto the full mesh. The hit gives the
//      tangent-space normal, the albedo and (by hemisphere rays) the occlusion.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const require = createRequire(import.meta.url);
const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  if (i < 0) {
    if (d === undefined) throw new Error('missing --' + k);
    return d;
  }
  return process.argv[i + 1];
};
const TARGET_TRIS = Number(arg('tris', '800'));
const outDir = arg('out');
mkdirSync(outDir, { recursive: true });

// ---- 1. Hi-res mesh: weld, smooth normals ------------------------------------------------------
const io = new NodeIO().registerExtensions([EXTTextureWebP]);
const doc = await io.read(arg('hi'));
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
let hiGeo = new BufferGeometry();
hiGeo.setAttribute(
  'position',
  new BufferAttribute(Float32Array.from(prim.getAttribute('POSITION').getArray()), 3),
);
hiGeo.setIndex(Array.from(prim.getIndices().getArray()));
hiGeo = mergeVertices(hiGeo, 1e-5);
hiGeo.computeVertexNormals();
// Make sure the normals point outwards: the topmost vertex's normal must point up.
{
  const P = hiGeo.attributes.position;
  const N = hiGeo.attributes.normal;
  let top = 0;
  for (let i = 1; i < P.count; i++) if (P.getY(i) > P.getY(top)) top = i;
  let score = 0;
  // Sum of (position - centroid) . normal over all vertices: positive when normals face outwards.
  const c = new Vector3();
  for (let i = 0; i < P.count; i++) c.add(new Vector3().fromBufferAttribute(P, i));
  c.multiplyScalar(1 / P.count);
  for (let i = 0; i < P.count; i++)
    score += new Vector3()
      .fromBufferAttribute(P, i)
      .sub(c)
      .dot(new Vector3().fromBufferAttribute(N, i));
  console.log(
    'top normal y',
    N.getY(top).toFixed(2),
    'outwardness',
    score > 0 ? 'outward' : 'inward',
  );
  if (score < 0) {
    for (let i = 0; i < N.count; i++) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
    const ix = hiGeo.index;
    for (let t = 0; t < ix.count; t += 3) {
      const b = ix.getX(t + 1);
      ix.setX(t + 1, ix.getX(t + 2));
      ix.setX(t + 2, b);
    }
  }
}
const hiBvh = new MeshBVH(hiGeo);
const hiPos = hiGeo.attributes.position.array;
const hiNrm = hiGeo.attributes.normal.array;
const hiIdx = hiGeo.index.array;
const hiCount = hiPos.length / 3;
console.log('hi-res', hiCount, 'vertices', hiIdx.length / 3, 'triangles');

// ---- Segments: each hand and the shield get their own triangle budget -------------------------
const SPLIT = new Map(
  arg('split', '')
    .split(',')
    .filter(Boolean)
    .map((e) => {
      const [k, v] = e.split(':');
      return [k, Number(v)];
    }),
);
const SHIELD_Z = Number(arg('shieldz', '-0.175')); // the shield box sits behind this plane
// `--shield box` replaces the decimated shield with a clean built plate (bevelled box); its relief
// (frame, bar, boss, rivets, sun) comes from the bake.
const SHIELD_BOX = arg('shield', 'decimate') === 'box';
const SHIELD_BEVEL = Number(arg('bevel', '0.025'));
const HAND_DIL = 0.02; // hand shells reach this far into the cuff so decimated borders overlap
const label = new Uint8Array(hiCount); // 0 body, 1 left hand, 2 right hand, 3 shield
if (SPLIT.size) {
  const skin = doc.getRoot().listSkins()[0];
  const names = skin.listJoints().map((j) => j.getName());
  const P0 = prim.getAttribute('POSITION').getArray();
  const J0 = prim.getAttribute('JOINTS_0').getArray();
  const W0 = prim.getAttribute('WEIGHTS_0').getArray();
  const J1 = prim.getAttribute('JOINTS_1').getArray();
  const W1 = prim.getAttribute('WEIGHTS_1').getArray();
  const key = (x, y, z) => `${x},${y},${z}`;
  const handOf = new Map();
  for (let v = 0; v < P0.length / 3; v++) {
    const acc = new Map();
    for (let k = 0; k < 4; k++) {
      acc.set(J0[v * 4 + k], (acc.get(J0[v * 4 + k]) ?? 0) + W0[v * 4 + k]);
      acc.set(J1[v * 4 + k], (acc.get(J1[v * 4 + k]) ?? 0) + W1[v * 4 + k]);
    }
    let best = 0;
    let bw = -1;
    for (const [j, w] of acc)
      if (w > bw) {
        bw = w;
        best = j;
      }
    const name = names[best];
    const left = name.startsWith('Left');
    if (/Hand/.test(name)) handOf.set(key(P0[v * 3], P0[v * 3 + 1], P0[v * 3 + 2]), left ? 1 : 2);
    else if (SPLIT.has('foot') && /(Foot|ToeBase)/.test(name))
      handOf.set(key(P0[v * 3], P0[v * 3 + 1], P0[v * 3 + 2]), left ? 4 : 5);
  }
  const counts = [0, 0, 0, 0, 0, 0];
  for (let v = 0; v < hiCount; v++) {
    let l = handOf.get(key(hiPos[v * 3], hiPos[v * 3 + 1], hiPos[v * 3 + 2])) ?? 0;
    if (
      l === 0 &&
      hiPos[v * 3 + 2] < SHIELD_Z &&
      (!SHIELD_BOX ||
        (Math.abs(hiPos[v * 3]) < 0.32 && hiPos[v * 3 + 1] > 0.6 && hiPos[v * 3 + 1] < 1.66))
    )
      l = 3;
    label[v] = l;
    counts[l]++;
  }
  console.log('segment vertices (body, hand L, hand R, shield, foot L, foot R)', counts.join(' '));
}

// ---- 2. Colour from the sheet, per hi-res vertex ------------------------------------------------
const sheet = PNG.sync.read(readFileSync(arg('sheet')));
const sheetAt = (px, py) => {
  const x0 = Math.max(0, Math.min(sheet.width - 2, Math.floor(px)));
  const y0 = Math.max(0, Math.min(sheet.height - 2, Math.floor(py)));
  const fx = Math.max(0, Math.min(1, px - x0));
  const fy = Math.max(0, Math.min(1, py - y0));
  const c = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const g = (x, y) => sheet.data[(y * sheet.width + x) * 4 + k];
    c[k] =
      (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) +
      (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
  }
  return c;
};
/** Figure bounds in one sheet panel: pixels that differ from the panel's background. */
function figureBounds(ox, oy, pw, ph) {
  const bg = [0, 0, 0];
  let n = 0;
  for (let x = 4; x < 40; x++)
    for (let y = 4; y < 40; y++) {
      for (let k = 0; k < 3; k++) bg[k] += sheet.data[((oy + y) * sheet.width + ox + x) * 4 + k];
      n++;
    }
  for (let k = 0; k < 3; k++) bg[k] /= n;
  const rowCount = new Array(ph).fill(0);
  const mask = [];
  for (let y = 10; y < ph - 10; y++)
    for (let x = 10; x < pw - 10; x++) {
      let d = 0;
      for (let k = 0; k < 3; k++)
        d += Math.abs(sheet.data[((oy + y) * sheet.width + ox + x) * 4 + k] - bg[k]);
      if (d > 110) {
        rowCount[y]++;
        mask.push([x, y]);
      }
    }
  // The ground line spans most of a row and is skipped; columns come from robust percentiles.
  const figure = mask.filter(([, y]) => rowCount[y] <= 300);
  const y0 = Math.min(...figure.map(([, y]) => y));
  const y1 = Math.max(...figure.map(([, y]) => y));
  const xs = figure
    .filter(([, y]) => y < y1 - 10)
    .map(([x]) => x)
    .sort((a, b) => a - b);
  return {
    x0: ox + xs[Math.floor(xs.length * 0.002)],
    x1: ox + xs[Math.floor(xs.length * 0.998)],
    y0: oy + y0,
    y1: oy + y1,
  };
}
const PW = sheet.width / 2;
const PH = sheet.height / 2;
const boundsFront = figureBounds(0, 0, PW, PH);
const boundsSide = figureBounds(PW, 0, PW, PH);
const boundsBack = figureBounds(0, PH, PW, PH);
console.log('figure bounds', JSON.stringify({ boundsFront, boundsSide, boundsBack }));
const mn = [1e9, 1e9, 1e9];
const mx = [-1e9, -1e9, -1e9];
for (let i = 0; i < hiPos.length; i += 3)
  for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], hiPos[i + k]);
    mx[k] = Math.max(mx[k], hiPos[i + k]);
  }
const hiH = mx[1] - mn[1];
function makeView(bounds, horizontal, sign, centre) {
  const scale = (bounds.y1 - bounds.y0) / hiH;
  const cx = (bounds.x0 + bounds.x1) / 2;
  return {
    px: (p) => cx + sign * (p[horizontal] - centre) * scale,
    py: (p) => bounds.y1 - (p[1] - mn[1]) * scale,
  };
}
const cxHi = (mn[0] + mx[0]) / 2;
const czHi = (mn[2] + mx[2]) / 2;
const views = [
  { name: 'front', ...makeView(boundsFront, 0, 1, cxHi), cam: new Vector3(0, 0, 1) },
  { name: 'back', ...makeView(boundsBack, 0, -1, cxHi), cam: new Vector3(0, 0, -1) },
  // The side panel faces right (+z to the right) and shows the export's -x side.
  { name: 'right', ...makeView(boundsSide, 2, 1, czHi), cam: new Vector3(-1, 0, 0) },
];
const VIEWPOW = Number(arg('viewpow', '2'));
// Sheet pixels seen at a grazing angle are stretched across the surface: past this, wait for fill.
const MINCOS = Number(arg('mincos', '0.14'));
const colour = new Float32Array(hiCount * 3);
const seen = new Uint8Array(hiCount);
{
  const ray = new Ray();
  const p = new Vector3();
  const nrm = new Vector3();
  let unseen = 0;
  for (let i = 0; i < hiCount; i++) {
    p.fromArray(hiPos, i * 3);
    nrm.fromArray(hiNrm, i * 3);
    let wsum = 0;
    let best = 0;
    const acc = [0, 0, 0];
    for (const v of views) {
      const cos = Math.max(0, nrm.dot(v.cam));
      if (cos < MINCOS) continue;
      const w = cos ** VIEWPOW;
      ray.origin.copy(p).addScaledVector(nrm, 0.004);
      ray.direction.copy(v.cam);
      if (hiBvh.raycastFirst(ray, DoubleSide, 0, 4)) continue; // hidden from this camera
      const c = sheetAt(v.px(p.toArray()), v.py(p.toArray()));
      wsum += w;
      best = Math.max(best, cos);
      for (let k = 0; k < 3; k++) acc[k] += c[k] * w;
    }
    // The sheet shows one side only: mirror it for the other (the figure is near symmetric).
    if (best < Math.max(0.23, MINCOS + 0.09)) {
      const v = views[2];
      const m = [-p.x, p.y, p.z];
      const mnrm = new Vector3(-nrm.x, nrm.y, nrm.z);
      const mcos = Math.max(0, mnrm.dot(v.cam));
      const w = mcos ** VIEWPOW;
      if (mcos > MINCOS) {
        ray.origin.set(-p.x, p.y, p.z).addScaledVector(mnrm, 0.004);
        ray.direction.copy(v.cam);
        if (!hiBvh.raycastFirst(ray, DoubleSide, 0, 4)) {
          const c = sheetAt(v.px(m), v.py(m));
          wsum += w * 0.8;
          for (let k = 0; k < 3; k++) acc[k] += c[k] * w * 0.8;
        }
      }
    }
    if (wsum < 1e-6) {
      unseen++;
      colour.set([128, 120, 110], i * 3);
      continue;
    }
    colour.set([acc[0] / wsum, acc[1] / wsum, acc[2] / wsum], i * 3);
    seen[i] = 1;
  }
  console.log('hi-res vertices with no view', unseen, 'of', hiCount);
}
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Clean the colour: the sheet's panels carry their own lighting and contact shadows, and the game
// lights the model again (and the normal and occlusion maps add the relief), so they would double.
if (arg('deshade', '0') === '1') {
  // Ambient occlusion per hi-res vertex (what the sheet's contact shadows roughly follow).
  const vao = new Float32Array(hiCount);
  const ray = new Ray();
  const nrm = new Vector3();
  const tt = new Vector3();
  const bt = new Vector3();
  const o = new Vector3();
  const RAYS = 12;
  for (let i = 0; i < hiCount; i++) {
    nrm.fromArray(hiNrm, i * 3);
    o.fromArray(hiPos, i * 3).addScaledVector(nrm, 0.01);
    tt.copy(nrm)
      .cross(Math.abs(nrm.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0))
      .normalize();
    bt.copy(nrm).cross(tt);
    let open = 0;
    for (let r = 0; r < RAYS; r++) {
      const u = (r + 0.5) / RAYS;
      const phi = r * 2.399963;
      const rr = Math.sqrt(u);
      ray.origin.copy(o);
      ray.direction
        .set(0, 0, 0)
        .addScaledVector(tt, rr * Math.cos(phi))
        .addScaledVector(bt, rr * Math.sin(phi))
        .addScaledVector(nrm, Math.sqrt(1 - u))
        .normalize();
      if (!hiBvh.raycastFirst(ray, DoubleSide, 0, 0.12)) open++;
    }
    vao[i] = open / RAYS;
  }
  // Directional light: fit luminance ~ a + b . n over every seen vertex (after taking occlusion out).
  // Materials are spread over all facings, so what is left is the lighting of the sheet.
  const A = Array.from({ length: 4 }, () => new Float64Array(5));
  let meanL = 0;
  let nSeen = 0;
  for (let i = 0; i < hiCount; i++) {
    if (!seen[i]) continue;
    const L = luma(colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]) / (0.4 + 0.6 * vao[i]);
    const f = [1, hiNrm[i * 3], hiNrm[i * 3 + 1], hiNrm[i * 3 + 2]];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) A[r][c] += f[r] * f[c];
      A[r][4] += f[r] * L;
    }
    meanL += luma(colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]);
    nSeen++;
  }
  meanL /= nSeen;
  for (let c = 0; c < 4; c++) {
    let piv = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 5; k++) A[r][k] -= f * A[c][k];
    }
  }
  const coef = A.map((row, r) => row[4] / row[r]);
  console.log('sheet light fit a, b', coef.map((x) => x.toFixed(1)).join(' '));
  const GAMMA = Number(arg('shadegamma', '0.9'));
  const AOGAMMA = Number(arg('aogamma', '0.8'));
  let meanOut = 0;
  for (let i = 0; i < hiCount; i++) {
    if (!seen[i]) continue;
    const lit =
      (coef[0] + coef[1] * hiNrm[i * 3] + coef[2] * hiNrm[i * 3 + 1] + coef[3] * hiNrm[i * 3 + 2]) /
      coef[0];
    const shade = Math.max(0.55, Math.min(1.6, lit)) ** GAMMA * (0.4 + 0.6 * vao[i]) ** AOGAMMA;
    for (let k = 0; k < 3; k++) colour[i * 3 + k] /= shade;
    meanOut += luma(colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]);
  }
  meanOut /= nSeen;
  for (let i = 0; i < hiCount; i++) {
    if (!seen[i]) continue;
    for (let k = 0; k < 3; k++)
      colour[i * 3 + k] = Math.max(0, Math.min(255, (colour[i * 3 + k] * meanL) / meanOut));
  }
  // The sheet's glints (polished steel, wet leather) are lighting too: fold the brightest few
  // percent of the luminance back towards the rest.
  const pct = Number(arg('highlights', '0'));
  if (pct > 0) {
    const ls = [];
    for (let i = 0; i < hiCount; i++)
      if (seen[i]) ls.push(luma(colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]));
    ls.sort((x, y) => x - y);
    const cap = ls[Math.floor(ls.length * pct)];
    for (let i = 0; i < hiCount; i++) {
      if (!seen[i]) continue;
      const l = luma(colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]);
      if (l <= cap) continue;
      const f = (cap + (l - cap) * 0.2) / l;
      for (let k = 0; k < 3; k++) colour[i * 3 + k] *= f;
    }
    console.log('highlight cap (luminance)', cap.toFixed(0));
  }
}
// Vertex neighbours (CSR), used to fill unseen surfaces and to smooth.
const deg = new Uint32Array(hiCount + 1);
for (let t = 0; t < hiIdx.length; t++) deg[hiIdx[t] + 1] += 2;
for (let v = 0; v < hiCount; v++) deg[v + 1] += deg[v];
const adj = new Uint32Array(deg[hiCount]);
{
  const next = deg.slice(0, hiCount);
  for (let t = 0; t < hiIdx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = hiIdx[t + e];
      const b = hiIdx[t + ((e + 1) % 3)];
      adj[next[a]++] = b;
      adj[next[b]++] = a;
    }
}
// Surfaces no sheet view reaches (undersides, inner faces) would otherwise get one flat grey that
// shows as pale streaks along hems and boots: grow the nearest real colour into them instead.
if (arg('fill', '0') === '1') {
  const known = Uint8Array.from(seen);
  let left = 0;
  for (let v = 0; v < hiCount; v++) if (!known[v]) left++;
  const before = left;
  for (let round = 0; round < 200 && left > 0; round++) {
    const got = [];
    for (let v = 0; v < hiCount; v++) {
      if (known[v]) continue;
      const acc = [0, 0, 0];
      let n = 0;
      for (let e = deg[v]; e < deg[v + 1]; e++) {
        const u = adj[e];
        if (!known[u]) continue;
        n++;
        for (let k = 0; k < 3; k++) acc[k] += colour[u * 3 + k];
      }
      if (n) got.push([v, acc[0] / n, acc[1] / n, acc[2] / n]);
    }
    if (!got.length) break;
    for (const [v, r, g, b] of got) {
      colour.set([r, g, b], v * 3);
      known[v] = 1;
      left--;
    }
  }
  for (let v = 0; v < hiCount; v++) seen[v] = known[v];
  console.log('filled', before - left, 'of', before, 'unseen vertices from neighbours');
}
// Edge-preserving smoothing over the mesh: removes the speckle and smear where sheet views blend
// but keeps the borders between materials (neighbours of a very different colour count for little).
{
  const iters = Number(arg('smooth', '0'));
  if (iters > 0) {
    const SIGMA2 = 2 * 28 * 28;
    let cur = colour;
    for (let it = 0; it < iters; it++) {
      const next = new Float32Array(cur);
      for (let v = 0; v < hiCount; v++) {
        if (!seen[v]) continue;
        let w0 = 1;
        const acc = [cur[v * 3], cur[v * 3 + 1], cur[v * 3 + 2]];
        for (let e = deg[v]; e < deg[v + 1]; e++) {
          const u = adj[e];
          if (!seen[u]) continue;
          const d2 =
            (cur[u * 3] - cur[v * 3]) ** 2 +
            (cur[u * 3 + 1] - cur[v * 3 + 1]) ** 2 +
            (cur[u * 3 + 2] - cur[v * 3 + 2]) ** 2;
          const w = Math.exp(-d2 / SIGMA2);
          w0 += w;
          for (let k = 0; k < 3; k++) acc[k] += cur[u * 3 + k] * w;
        }
        for (let k = 0; k < 3; k++) next[v * 3 + k] = acc[k] / w0;
      }
      cur = next;
    }
    colour.set(cur);
  }
}

// ---- 3. Decimate and unwrap --------------------------------------------------------------------
await MeshoptSimplifier.ready;
const FLAGS = arg('flags', '').split(',').filter(Boolean);
const SLIVER = Number(arg('sliver', '0'));
const positionsF32 = Float32Array.from(hiPos);
/** Decimate a triangle list (global vertex ids) to a budget, then drop sliver triangles. */
function decimate(indices, budget, name, sliver = SLIVER) {
  const [simplified, err] = MeshoptSimplifier.simplify(
    Uint32Array.from(indices),
    positionsF32,
    3,
    budget * 3,
    1.0,
    FLAGS,
  );
  // Fingers and straps collapse into long thin slivers that read as spikes: drop triangles whose
  // longest edge squared is more than `sliver` times twice their area.
  const kept = [];
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (let t = 0; t < simplified.length; t += 3) {
    a.fromArray(hiPos, simplified[t] * 3);
    b.fromArray(hiPos, simplified[t + 1] * 3);
    c.fromArray(hiPos, simplified[t + 2] * 3);
    const area2 = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).length();
    const l2 = Math.max(a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a));
    if (sliver > 0 && l2 / (area2 || 1e-12) > sliver) continue;
    kept.push(simplified[t], simplified[t + 1], simplified[t + 2]);
  }
  console.log(
    `${name}: ${indices.length / 3} -> ${simplified.length / 3} triangles (error ${err.toFixed(4)}), ` +
      `${(simplified.length - kept.length) / 3} slivers removed`,
  );
  return kept;
}
let lowIdx = [];
if (SPLIT.size) {
  const LIMBS = { 1: 'handL', 2: 'handR', 4: 'footL', 5: 'footR' };
  const segs = { body: [], shield: [], handL: [], handR: [], footL: [], footR: [] };
  // Vertices within HAND_DIL of a hand vertex, per side, from a grid hash.
  const cell = (x) => Math.floor(x / HAND_DIL);
  const grid = {};
  for (const id of Object.keys(LIMBS)) grid[id] = new Map();
  for (let v = 0; v < hiCount; v++) {
    const side = label[v];
    if (!LIMBS[side]) continue;
    const k = `${cell(hiPos[v * 3])},${cell(hiPos[v * 3 + 1])},${cell(hiPos[v * 3 + 2])}`;
    const list = grid[side].get(k) ?? [];
    list.push(v);
    grid[side].set(k, list);
  }
  const near = {};
  for (const id of Object.keys(LIMBS)) near[id] = new Uint8Array(hiCount);
  for (const side of Object.keys(LIMBS).map(Number))
    for (let v = 0; v < hiCount; v++) {
      if (label[v] === side) {
        near[side][v] = 1;
        continue;
      }
      const cx = cell(hiPos[v * 3]),
        cy = cell(hiPos[v * 3 + 1]),
        cz = cell(hiPos[v * 3 + 2]);
      let ok = false;
      for (let dx = -1; dx <= 1 && !ok; dx++)
        for (let dy = -1; dy <= 1 && !ok; dy++)
          for (let dz = -1; dz <= 1 && !ok; dz++)
            for (const u of grid[side].get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
              const d2 =
                (hiPos[u * 3] - hiPos[v * 3]) ** 2 +
                (hiPos[u * 3 + 1] - hiPos[v * 3 + 1]) ** 2 +
                (hiPos[u * 3 + 2] - hiPos[v * 3 + 2]) ** 2;
              if (d2 < HAND_DIL * HAND_DIL) {
                ok = true;
                break;
              }
            }
      if (ok) near[side][v] = 1;
    }
  for (let t = 0; t < hiIdx.length; t += 3) {
    const a = hiIdx[t],
      b = hiIdx[t + 1],
      c = hiIdx[t + 2];
    const tri = [a, b, c];
    let inHand = false;
    for (const side of Object.keys(LIMBS).map(Number)) {
      if (near[side][a] && near[side][b] && near[side][c]) segs[LIMBS[side]].push(...tri);
      if (label[a] === side && label[b] === side && label[c] === side) inHand = true;
    }
    const shieldVerts = (label[a] === 3) + (label[b] === 3) + (label[c] === 3);
    if (shieldVerts === 3) segs.shield.push(...tri);
    // In box mode no triangle that touches the shield stays in the body: the plate hides that part.
    else if (!inHand && !(SHIELD_BOX && shieldVerts > 0)) segs.body.push(...tri);
  }
  for (const [name, budgetKey] of [
    ['body', 'body'],
    ['shield', 'shield'],
    ['handL', 'hand'],
    ['handR', 'hand'],
    ['footL', 'foot'],
    ['footR', 'foot'],
  ].filter(([name, key]) => !(SHIELD_BOX && name === 'shield') && SPLIT.has(key)))
    // Only the hands are cleaned of slivers: on plates (the shield) long thin triangles are real.
    lowIdx.push(
      ...decimate(segs[name], SPLIT.get(budgetKey), name, name.startsWith('hand') ? SLIVER : 0),
    );
} else {
  lowIdx = decimate(Array.from(hiIdx), TARGET_TRIS, 'whole');
}
// Compact to the used vertices.
const remap = new Map();
const lowPos = [];
const lowIdxC = [];
for (const v of lowIdx) {
  let n = remap.get(v);
  if (n === undefined) {
    n = lowPos.length / 3;
    remap.set(v, n);
    lowPos.push(hiPos[v * 3], hiPos[v * 3 + 1], hiPos[v * 3 + 2]);
  }
  lowIdxC.push(n);
}
if (SHIELD_BOX) {
  // Fit a bevelled box to the shield's extents (robust percentiles) and append it as its own part.
  const xs = [];
  const ys = [];
  const zs = [];
  for (let v = 0; v < hiCount; v++)
    if (label[v] === 3) {
      xs.push(hiPos[v * 3]);
      ys.push(hiPos[v * 3 + 1]);
      zs.push(hiPos[v * 3 + 2]);
    }
  const pct = (a, q) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)];
  const x0 = pct(xs, 0.005),
    x1 = pct(xs, 0.995),
    y0 = pct(ys, 0.005),
    y1 = pct(ys, 0.995),
    zOut = pct(zs, 0.01),
    zIn = pct(zs, 0.995);
  console.log(
    'shield box x',
    x0.toFixed(3),
    x1.toFixed(3),
    'y',
    y0.toFixed(3),
    y1.toFixed(3),
    'z',
    zOut.toFixed(3),
    zIn.toFixed(3),
  );
  const b = SHIELD_BEVEL;
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    cz = (zOut + zIn) / 2;
  const rect = (ax, ay, z) => [
    [x0 + ax, y0 + ay, z],
    [x1 - ax, y0 + ay, z],
    [x1 - ax, y1 - ay, z],
    [x0 + ax, y1 - ay, z],
  ];
  const A = rect(b, b, zOut); // front face
  const B = rect(0, 0, zOut + b); // widest, one bevel back
  const C = rect(0, 0, zIn); // where it meets the back
  const addTri = (p, q, r) => {
    // Wind each triangle so its normal points away from the box's centre.
    const e1 = new Vector3(...q).sub(new Vector3(...p));
    const e2 = new Vector3(...r).sub(new Vector3(...p));
    const n = e1.cross(e2);
    const mid = new Vector3(...p)
      .add(new Vector3(...q))
      .add(new Vector3(...r))
      .multiplyScalar(1 / 3);
    const out = mid.sub(new Vector3(cx, cy, cz));
    const tri = n.dot(out) >= 0 ? [p, q, r] : [p, r, q];
    for (const pt of tri) {
      lowIdxC.push(lowPos.length / 3);
      lowPos.push(...pt);
    }
  };
  const quad = (p, q, r, t) => {
    addTri(p, q, r);
    addTri(p, r, t);
  };
  quad(A[0], A[1], A[2], A[3]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(A[i], A[j], B[j], B[i]); // bevel
    quad(B[i], B[j], C[j], C[i]); // side wall
  }
  console.log('shield box triangles', 2 + 8 + 8);
}
let lowGeo = new BufferGeometry();
lowGeo.setAttribute('position', new BufferAttribute(Float32Array.from(lowPos), 3));
lowGeo.setIndex(lowIdxC);
const CREASE = Number(arg('crease', '0'));
if (CREASE > 0) {
  // Split vertices where faces meet at a sharp angle so boxes (the shield, pouches) keep their edges.
  lowGeo = mergeVertices(toCreasedNormals(lowGeo, (CREASE * Math.PI) / 180), 1e-5);
  lowPos.length = 0;
  lowPos.push(...lowGeo.attributes.position.array);
  lowIdxC.length = 0;
  lowIdxC.push(...lowGeo.index.array);
} else {
  lowGeo.computeVertexNormals();
}
const lowN = lowGeo.attributes.normal.array;
console.log('low', lowPos.length / 3, 'vertices', lowIdxC.length / 3, 'triangles');

const { Api } = await import(new URL('./node_modules/xatlasjs/dist/node/api.mjs', import.meta.url));
const createXAtlasModule = require('xatlasjs/dist/node/xatlas.js');
const XAtlas = Api(createXAtlasModule);
const api = await new Promise((resolve) => {
  const a = new XAtlas(
    () => resolve(a),
    () => require.resolve('xatlasjs/dist/node/xatlas.wasm'),
    null,
  );
});
api.createAtlas();
api.addMesh(
  Uint16Array.from(lowIdxC),
  Float32Array.from(lowPos),
  Float32Array.from(lowN),
  null,
  'low',
  true,
  false,
);
const atlas = api.generateAtlas(
  { maxIterations: 4 },
  { padding: 4, texelsPerUnit: Number(arg('tpu', '0')), createImage: false },
);
const am = atlas.meshes[0];
const W = atlas.width;
const H = atlas.height;
const xref = am.oldIndexes;
const nIdx = am.index;
const uv = new Float32Array(am.vertexCount * 2);
for (let i = 0; i < uv.length; i++) uv[i] = am.vertex.coords1[i];
console.log(
  `atlas ${W} x ${H}, ${atlas.texelsPerUnit.toFixed(0)} texels per metre, vertices ${lowPos.length / 3} -> ${am.vertexCount}`,
);

// ---- 4. Bake -----------------------------------------------------------------------------------
const normalMap = new Uint8ClampedArray(W * H * 4); // tangent-space normal in glTF convention
const aoMap = new Uint8ClampedArray(W * H * 4);
const albedo = new Uint8ClampedArray(W * H * 4);
const covered = new Uint8Array(W * H);
const CAGE = Number(arg('cage', '0.06'));
const MAX_DIST = Number(arg('reach', '0.10'));
const EXPOSURE = Number(arg('exposure', '1.25'));
const AO_RAYS = 16;
const AO_DIST = 0.15;
const dirs = [];
for (let i = 0; i < AO_RAYS; i++) {
  const u = (i + 0.5) / AO_RAYS;
  const phi = i * 2.399963;
  const r = Math.sqrt(u);
  dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)]);
}
const ray = new Ray();
const hit = { point: new Vector3(), distance: 0, faceIndex: 0 };
const faceBary = (fi, point) => {
  const ia = hiIdx[fi * 3],
    ib = hiIdx[fi * 3 + 1],
    ic = hiIdx[fi * 3 + 2];
  const pa = new Vector3().fromArray(hiPos, ia * 3);
  const pb = new Vector3().fromArray(hiPos, ib * 3);
  const pc = new Vector3().fromArray(hiPos, ic * 3);
  const v0 = pb.clone().sub(pa),
    v1 = pc.clone().sub(pa),
    v2 = point.clone().sub(pa);
  const d00 = v0.dot(v0),
    d01 = v0.dot(v1),
    d11 = v1.dot(v1),
    d20 = v2.dot(v0),
    d21 = v2.dot(v1);
  const den = d00 * d11 - d01 * d01 || 1;
  const v = (d11 * d20 - d01 * d21) / den;
  const w = (d00 * d21 - d01 * d20) / den;
  return { ia, ib, ic, u: 1 - v - w, v, w };
};
let texels = 0;
let far = 0;
let badNormal = 0;
const t0 = Date.now();
for (let tri = 0; tri < nIdx.length / 3; tri++) {
  const vi = [nIdx[tri * 3], nIdx[tri * 3 + 1], nIdx[tri * 3 + 2]];
  const U = vi.map((v) => [uv[v * 2] * W, uv[v * 2 + 1] * H]);
  const P = vi.map((v) => new Vector3().fromArray(lowPos, xref[v] * 3));
  const N = vi.map((v) => new Vector3().fromArray(lowN, xref[v] * 3));
  const du1 = U[1][0] - U[0][0],
    dv1 = U[1][1] - U[0][1];
  const du2 = U[2][0] - U[0][0],
    dv2 = U[2][1] - U[0][1];
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-9) continue;
  const e1 = P[1].clone().sub(P[0]);
  const e2 = P[2].clone().sub(P[0]);
  const T = e1
    .clone()
    .multiplyScalar(dv2)
    .addScaledVector(e2, -dv1)
    .multiplyScalar(1 / det)
    .normalize();
  const B = e2
    .clone()
    .multiplyScalar(du1)
    .addScaledVector(e1, -du2)
    .multiplyScalar(1 / det)
    .normalize();
  const minx = Math.max(0, Math.floor(Math.min(U[0][0], U[1][0], U[2][0])) - 1);
  const maxx = Math.min(W - 1, Math.ceil(Math.max(U[0][0], U[1][0], U[2][0])) + 1);
  const miny = Math.max(0, Math.floor(Math.min(U[0][1], U[1][1], U[2][1])) - 1);
  const maxy = Math.min(H - 1, Math.ceil(Math.max(U[0][1], U[1][1], U[2][1])) + 1);
  const p = new Vector3();
  const n = new Vector3();
  const hn = new Vector3();
  for (let y = miny; y <= maxy; y++)
    for (let x = minx; x <= maxx; x++) {
      const px = x + 0.5,
        py = y + 0.5;
      const w0 = ((U[1][0] - px) * (U[2][1] - py) - (U[2][0] - px) * (U[1][1] - py)) / det;
      const w1 = ((U[2][0] - px) * (U[0][1] - py) - (U[0][0] - px) * (U[2][1] - py)) / det;
      const w2 = 1 - w0 - w1;
      const e = -0.02;
      if (w0 < e || w1 < e || w2 < e) continue;
      const o = y * W + x;
      if (covered[o]) continue;
      p.set(0, 0, 0).addScaledVector(P[0], w0).addScaledVector(P[1], w1).addScaledVector(P[2], w2);
      n.set(0, 0, 0)
        .addScaledVector(N[0], w0)
        .addScaledVector(N[1], w1)
        .addScaledVector(N[2], w2)
        .normalize();
      // Outermost hi-res surface along the low normal inside a cage; else the nearest point.
      let h = null;
      ray.origin.copy(p).addScaledVector(n, CAGE);
      ray.direction.copy(n).negate();
      const rh = hiBvh.raycastFirst(ray, DoubleSide, 0, CAGE + MAX_DIST);
      if (rh) {
        hit.point.copy(rh.point);
        hit.faceIndex = rh.faceIndex;
        h = hit;
      } else {
        h = hiBvh.closestPointToPoint(p, hit, 0, MAX_DIST);
      }
      covered[o] = 1;
      texels++;
      const q = o * 4;
      if (!h) {
        far++;
        normalMap.set([128, 128, 255, 255], q);
        aoMap.set([255, 255, 255, 255], q);
        albedo.set([128, 120, 110, 255], q);
        continue;
      }
      const fb = faceBary(h.faceIndex, h.point);
      hn.set(0, 0, 0)
        .addScaledVector(new Vector3().fromArray(hiNrm, fb.ia * 3), fb.u)
        .addScaledVector(new Vector3().fromArray(hiNrm, fb.ib * 3), fb.v)
        .addScaledVector(new Vector3().fromArray(hiNrm, fb.ic * 3), fb.w)
        .normalize();
      for (let k = 0; k < 3; k++) {
        const s =
          colour[fb.ia * 3 + k] * fb.u +
          colour[fb.ib * 3 + k] * fb.v +
          colour[fb.ic * 3 + k] * fb.w;
        albedo[q + k] = Math.round(Math.max(0, Math.min(255, s * EXPOSURE)));
      }
      albedo[q + 3] = 255;
      if (hn.dot(n) < 0.34) {
        badNormal++;
        normalMap.set([128, 128, 255, 255], q);
      } else {
        // Orthonormal frame at the texel; B follows the UV's handedness. glTF's green channel points
        // towards decreasing v (up the image), so it is minus the derivative along v.
        const To = T.clone().addScaledVector(n, -T.dot(n)).normalize();
        const Bo = n.clone().cross(To);
        if (Bo.dot(B) < 0) Bo.negate();
        const c = [hn.dot(To), -hn.dot(Bo), hn.dot(n)];
        const cl = Math.hypot(c[0], c[1], c[2]) || 1;
        normalMap[q] = Math.round(((c[0] / cl) * 0.5 + 0.5) * 255);
        normalMap[q + 1] = Math.round(((c[1] / cl) * 0.5 + 0.5) * 255);
        normalMap[q + 2] = Math.round(((c[2] / cl) * 0.5 + 0.5) * 255);
        normalMap[q + 3] = 255;
      }
      // Ambient occlusion at the hi-res hit point.
      const o2 = h.point.clone().addScaledVector(hn, 0.012);
      const tt = hn
        .clone()
        .cross(Math.abs(hn.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0))
        .normalize();
      const bt = hn.clone().cross(tt);
      let open = 0;
      for (const d of dirs) {
        ray.origin.copy(o2);
        ray.direction
          .set(0, 0, 0)
          .addScaledVector(tt, d[0])
          .addScaledVector(bt, d[1])
          .addScaledVector(hn, d[2])
          .normalize();
        if (!hiBvh.raycastFirst(ray, DoubleSide, 0, AO_DIST)) open++;
      }
      const ao = Math.round((0.5 + 0.5 * (open / AO_RAYS)) * 255);
      aoMap.set([ao, ao, ao, 255], q);
    }
}
console.log(
  `baked ${texels} texels in ${((Date.now() - t0) / 1000).toFixed(1)} s; ${far} out of reach, ${badNormal} flat normal`,
);

// Dilate charts so mip-mapping and bilinear taps never reach the background.
function dilate(buf, passes) {
  const cov = covered.slice();
  for (let pass = 0; pass < passes; pass++) {
    const snap = cov.slice();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = y * W + x;
        if (snap[o]) continue;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx,
            ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const s = ny * W + nx;
          if (!snap[s]) continue;
          for (let k = 0; k < 4; k++) buf[o * 4 + k] = buf[s * 4 + k];
          cov[o] = 2;
          break;
        }
      }
  }
  return cov;
}
dilate(normalMap, 6);
dilate(aoMap, 6);
const cov = dilate(albedo, 6);
for (let o = 0; o < W * H; o++)
  if (!cov[o]) {
    normalMap.set([128, 128, 255, 255], o * 4);
    aoMap.set([255, 255, 255, 255], o * 4);
    albedo.set([128, 120, 110, 255], o * 4);
  }

const raw = { raw: { width: W, height: H, channels: 4 } };
const png = (d) =>
  sharp(Buffer.from(d.buffer), raw).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
const jpg = (d) =>
  sharp(Buffer.from(d.buffer), raw)
    .removeAlpha()
    .jpeg({ quality: 88, chromaSubsampling: '4:4:4' })
    .toBuffer();
const WEBP = arg('webp', '0') === '1';
const AO_SIZE = Number(arg('aosize', '0')); // occlusion is soft: a smaller map is enough
const webp = (d, quality) =>
  sharp(Buffer.from(d.buffer), raw)
    .removeAlpha()
    .webp({ quality, smartSubsample: false })
    .toBuffer();
const normalBuf = WEBP ? await webp(normalMap, 92) : await png(normalMap);
let aoSharp = sharp(Buffer.from(aoMap.buffer), raw).removeAlpha().extractChannel(0);
if (AO_SIZE > 0)
  aoSharp = aoSharp.resize(
    Math.round((W * AO_SIZE) / Math.max(W, H)),
    Math.round((H * AO_SIZE) / Math.max(W, H)),
    { kernel: 'lanczos3' },
  );
const aoBuf = await (
  WEBP ? aoSharp.webp({ quality: 85 }) : aoSharp.png({ compressionLevel: 9 })
).toBuffer();
const albedoBuf = WEBP ? await webp(albedo, 88) : await jpg(albedo);
const EXT = WEBP ? 'webp' : null;
writeFileSync(join(outDir, `warden-lofi-normal.${EXT ?? 'png'}`), normalBuf);
writeFileSync(join(outDir, `warden-lofi-ao.${EXT ?? 'png'}`), aoBuf);
writeFileSync(join(outDir, `warden-lofi-albedo.${EXT ?? 'jpg'}`), albedoBuf);
console.log('maps', normalBuf.length, aoBuf.length, albedoBuf.length, 'bytes');

// ---- 5. GLB ------------------------------------------------------------------------------------
{
  const out = new Document();
  if (WEBP) out.createExtension(EXTTextureWebP).setRequired(true);
  const buffer = out.createBuffer();
  const pos = out
    .createAccessor()
    .setType('VEC3')
    .setArray(
      Float32Array.from(
        Array.from(
          { length: am.vertexCount * 3 },
          (_, i) => lowPos[xref[Math.floor(i / 3)] * 3 + (i % 3)],
        ),
      ),
    )
    .setBuffer(buffer);
  const nor = out
    .createAccessor()
    .setType('VEC3')
    .setArray(
      Float32Array.from(
        Array.from(
          { length: am.vertexCount * 3 },
          (_, i) => lowN[xref[Math.floor(i / 3)] * 3 + (i % 3)],
        ),
      ),
    )
    .setBuffer(buffer);
  const tex = out.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer);
  const idx = out
    .createAccessor()
    .setType('SCALAR')
    .setArray(Uint16Array.from(nIdx))
    .setBuffer(buffer);
  const mkTex = (name, buf, mime) =>
    out.createTexture(name).setImage(new Uint8Array(buf)).setMimeType(mime);
  const material = out
    .createMaterial('warden-lofi')
    .setBaseColorTexture(mkTex('albedo', albedoBuf, WEBP ? 'image/webp' : 'image/jpeg'))
    .setNormalTexture(mkTex('normal', normalBuf, WEBP ? 'image/webp' : 'image/png'))
    .setOcclusionTexture(mkTex('ao', aoBuf, WEBP ? 'image/webp' : 'image/png'))
    .setRoughnessFactor(0.75)
    .setMetallicFactor(0);
  const p = out
    .createPrimitive()
    .setAttribute('POSITION', pos)
    .setAttribute('NORMAL', nor)
    .setAttribute('TEXCOORD_0', tex)
    .setIndices(idx)
    .setMaterial(material);
  const mesh = out.createMesh('warden-lofi').addPrimitive(p);
  const node = out.createNode('warden-lofi').setMesh(mesh);
  out.createScene('scene').addChild(node);
  await io.write(join(outDir, 'warden-lofi.glb'), out);
}
console.log('wrote', outDir, `${W} x ${H}, ${nIdx.length / 3} triangles`);
