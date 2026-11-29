// Bakes the Hyper3D Warden onto the game's L0 mesh: a tangent-space normal map, ambient occlusion and
// albedo (projected from the approved reference sheet), into the UV atlas made by `unwrap.mjs`.
//
//   node bake.mjs --low low.json --unwrap unwrap.json --aligned aligned.json --hi hyper3d.glb \
//                 --sheet halden-wardens.png --out dir
//
// `aligned.json` is the Hyper3D mesh re-posed onto the game's rest pose (`align-hi.mjs`); colours are
// projected in the export's own pose (it matches the sheet), then carried over per vertex.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { PNG } from 'pngjs';
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const require = createRequire(import.meta.url);
void require;
const arg = (k) => {
  const i = process.argv.indexOf('--' + k);
  if (i < 0) throw new Error('missing --' + k);
  return process.argv[i + 1];
};
const low = JSON.parse(readFileSync(arg('low'), 'utf8'));
const unwrap = JSON.parse(readFileSync(arg('unwrap'), 'utf8'));
const aligned = JSON.parse(readFileSync(arg('aligned'), 'utf8'));
const outDir = arg('out');
mkdirSync(outDir, { recursive: true });
const W = unwrap.width;
const H = unwrap.height;

// ---- Hi-res mesh (aligned pose) with smooth normals, split into parts -------------------------
const doc = await new NodeIO().read(arg('hi'));
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const origPos = prim.getAttribute('POSITION').getArray(); // export pose, +z forward
const hiIdx = Uint32Array.from(aligned.indices);
const hiCount = aligned.positions.length / 3;

const PART_FOR_ROLE = (r) => (r === 'hips' || r === 'spine' || r === 'chest' ? 'torso' : r);
const partNames = aligned.parts;
const partOfHiVertex = Uint8Array.from(aligned.partId);

/** Geometry from positions and a subset of triangles, with welded smooth normals. */
function makeGeometry(positions, triFilter) {
  const idx = [];
  for (let t = 0; t < hiIdx.length; t += 3)
    if (triFilter(t / 3)) idx.push(hiIdx[t], hiIdx[t + 1], hiIdx[t + 2]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(positions), 3));
  g.setIndex(idx);
  return g;
}
function weldAndNormals(g) {
  g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-5);
  m.computeVertexNormals();
  return m;
}

const alignedAll = weldAndNormals(makeGeometry(aligned.positions, () => true));
const bvhAll = new MeshBVH(alignedAll);
const partGeo = new Map();
const partBvh = new Map();
for (let p = 0; p < partNames.length; p++) {
  const g = weldAndNormals(
    makeGeometry(aligned.positions, (t) => partOfHiVertex[hiIdx[t * 3]] === p),
  );
  partGeo.set(partNames[p], g);
  partBvh.set(partNames[p], new MeshBVH(g));
}
console.log('parts', partNames.map((n) => `${n}:${partGeo.get(n).index.count / 3}`).join(' '));

// ---- Colour: project the sheet onto the export-pose mesh, per vertex ---------------------------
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
  let x0 = 1e9,
    x1 = -1,
    y0 = 1e9,
    y1 = -1;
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
  // Rows first (the ground line spans most of a row and is skipped), then columns from robust
  // percentiles of the figure's own pixels so stray specks and shadow ends do not stretch the box.
  const figure = mask.filter(([, y]) => rowCount[y] <= 300);
  y0 = Math.min(...figure.map(([, y]) => y));
  y1 = Math.max(...figure.map(([, y]) => y));
  const xs = figure
    .filter(([, y]) => y < y1 - 10)
    .map(([x]) => x)
    .sort((a, b) => a - b);
  x0 = xs[Math.floor(xs.length * 0.002)];
  x1 = xs[Math.floor(xs.length * 0.998)];
  return { x0: ox + x0, x1: ox + x1, y0: oy + y0, y1: oy + y1 };
}
const PW = sheet.width / 2;
const PH = sheet.height / 2;
const boundsFront = figureBounds(0, 0, PW, PH);
const boundsSide = figureBounds(PW, 0, PW, PH);
const boundsBack = figureBounds(0, PH, PW, PH);
console.log('figure bounds', JSON.stringify({ boundsFront, boundsSide, boundsBack }));

// Export-pose extents.
const mn = [1e9, 1e9, 1e9];
const mx = [-1e9, -1e9, -1e9];
for (let i = 0; i < origPos.length; i += 3)
  for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], origPos[i + k]);
    mx[k] = Math.max(mx[k], origPos[i + k]);
  }
const hiH = mx[1] - mn[1];
/** A view: pixel position of a point, and its camera direction (towards the camera). */
function makeView(bounds, horizontal, sign, centre) {
  const scale = (bounds.y1 - bounds.y0) / hiH;
  const cx = (bounds.x0 + bounds.x1) / 2;
  return {
    px: (p) => cx + sign * (p[horizontal] - centre) * scale,
    py: (p) => bounds.y1 - (p[1] - mn[1]) * scale,
    scale,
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
// Export-pose geometry for the visibility rays and normals.
const origG = weldAndNormals(makeGeometry(origPos, () => true));
const origBvh = new MeshBVH(origG);
const flipX = (p) => [-p[0], p[1], p[2]];

// Colour per aligned (welded) vertex position: aligned and export-pose meshes share vertex order
// before welding, so colour is computed per original vertex and carried through the weld by position.
const origNormals = new Float32Array(origPos.length);
{
  // Smooth normals per original (unwelded) vertex: face-weighted average over coincident positions.
  const key = (i) =>
    `${Math.round(origPos[i * 3] * 1e5)},${Math.round(origPos[i * 3 + 1] * 1e5)},${Math.round(origPos[i * 3 + 2] * 1e5)}`;
  const acc = new Map();
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3();
  for (let t = 0; t < hiIdx.length; t += 3) {
    const [i0, i1, i2] = [hiIdx[t], hiIdx[t + 1], hiIdx[t + 2]];
    a.fromArray(origPos, i0 * 3);
    b.fromArray(origPos, i1 * 3);
    c.fromArray(origPos, i2 * 3);
    n.copy(b).sub(a).cross(c.clone().sub(a));
    for (const i of [i0, i1, i2]) {
      const k = key(i);
      const v = acc.get(k) ?? [0, 0, 0];
      v[0] += n.x;
      v[1] += n.y;
      v[2] += n.z;
      acc.set(k, v);
    }
  }
  for (let i = 0; i < hiCount; i++) {
    const v = acc.get(key(i));
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    origNormals.set([v[0] / l, v[1] / l, v[2] / l], i * 3);
  }
}
void origNormals;
const colour = new Float32Array(hiCount * 3);
{
  const ray = new Ray();
  const p = new Vector3();
  const nrm = new Vector3();
  let unseen = 0;
  for (let i = 0; i < hiCount; i++) {
    p.fromArray(origPos, i * 3);
    nrm.fromArray(origNormals, i * 3);
    let wsum = 0;
    const acc = [0, 0, 0];
    for (const v of views) {
      let w = Math.max(0, nrm.dot(v.cam));
      w = w * w;
      if (w < 0.02) continue;
      ray.origin.copy(p).addScaledVector(nrm, 0.004);
      ray.direction.copy(v.cam);
      if (origBvh.raycastFirst(ray, DoubleSide, 0, 4)) continue; // hidden from this camera
      const c = sheetAt(v.px(p.toArray()), v.py(p.toArray()));
      wsum += w;
      acc[0] += c[0] * w;
      acc[1] += c[1] * w;
      acc[2] += c[2] * w;
    }
    // The sheet shows one side only: mirror it for the other (the figure is near symmetric).
    if (wsum < 0.05) {
      const v = views[2];
      const m = [-p.x, p.y, p.z];
      const mnrm = new Vector3(-nrm.x, nrm.y, nrm.z);
      const w = Math.max(0, mnrm.dot(v.cam)) ** 2;
      if (w > 0.02) {
        ray.origin.set(-p.x, p.y, p.z).addScaledVector(mnrm, 0.004);
        ray.direction.copy(v.cam);
        if (!origBvh.raycastFirst(ray, DoubleSide, 0, 4)) {
          const c = sheetAt(v.px(m), v.py(m));
          wsum += w * 0.8;
          acc[0] += c[0] * w * 0.8;
          acc[1] += c[1] * w * 0.8;
          acc[2] += c[2] * w * 0.8;
        }
      }
    }
    if (wsum < 0.02) {
      unseen++;
      colour.set([128, 120, 110], i * 3);
      continue;
    }
    colour.set([acc[0] / wsum, acc[1] / wsum, acc[2] / wsum], i * 3);
  }
  console.log('vertices with no view', unseen, 'of', hiCount);
}
void flipX;
// Colour per welded vertex of each aligned geometry: look up by position.
const colourByKey = new Map();
const keyOf = (x, y, z) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
// Aligned positions differ from export positions, so key on the vertex index through the part geometry's
// own welded position; build the map from the aligned positions array.
for (let i = 0; i < hiCount; i++)
  colourByKey.set(
    keyOf(aligned.positions[i * 3], aligned.positions[i * 3 + 1], aligned.positions[i * 3 + 2]),
    i,
  );
const colourOfGeoVertex = (g, vi) =>
  colourByKey.get(
    keyOf(
      g.attributes.position.getX(vi),
      g.attributes.position.getY(vi),
      g.attributes.position.getZ(vi),
    ),
  );

// ---- Raster the low mesh's UV charts, look up the hi-res surface per texel ---------------------
const lowPos = low.positions;
const lowNrm = low.normals;
const xref = unwrap.xref;
const nIdx = unwrap.indices;
const uv = unwrap.uvs;
const roleOf = (v) => low.roles[xref[v]];
const normalMap = new Uint8ClampedArray(W * H * 4); // nx, ny, ao, coverage
const albedo = new Uint8ClampedArray(W * H * 4);
const covered = new Uint8Array(W * H);
const MAX_DIST = 0.07;
const CAGE = 0.05;
// The sheet's own shading is in its pixels; lifting them keeps the game's lighting from doubling it.
const EXPOSURE = 1.25;
const AO_RAYS = 12;
const AO_DIST = 0.12;

const dirs = [];
for (let i = 0; i < AO_RAYS; i++) {
  // Fibonacci hemisphere (z up), cosine weighted.
  const u = (i + 0.5) / AO_RAYS;
  const phi = i * 2.399963;
  const r = Math.sqrt(u);
  dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)]);
}

const tmp = {
  p: new Vector3(),
  n: new Vector3(),
  t: new Vector3(),
  b: new Vector3(),
  a: new Vector3(),
  bb: new Vector3(),
  c: new Vector3(),
  hit: { point: new Vector3(), distance: 0, faceIndex: 0 },
  ray: new Ray(),
  o: new Vector3(),
  hn: new Vector3(),
  bary: new Vector3(),
};
const faceBary = (g, fi, point) => {
  const ia = g.index.getX(fi * 3),
    ib = g.index.getX(fi * 3 + 1),
    ic = g.index.getX(fi * 3 + 2);
  const pa = new Vector3().fromBufferAttribute(g.attributes.position, ia);
  const pb = new Vector3().fromBufferAttribute(g.attributes.position, ib);
  const pc = new Vector3().fromBufferAttribute(g.attributes.position, ic);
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

const tiltStat = new Array(10).fill(0);
const partStat = {};
let texels = 0;
let far = 0;
const t0 = Date.now();
for (let tri = 0; tri < nIdx.length / 3; tri++) {
  const vi = [nIdx[tri * 3], nIdx[tri * 3 + 1], nIdx[tri * 3 + 2]];
  const part = PART_FOR_ROLE(roleOf(vi[0]));
  const geo = partGeo.get(part);
  const bvh = partBvh.get(part);
  if (!geo) throw new Error('no part for ' + part);
  const U = vi.map((v) => [uv[v * 2] * W, uv[v * 2 + 1] * H]);
  const P = vi.map(
    (v) => new Vector3(lowPos[xref[v] * 3], lowPos[xref[v] * 3 + 1], lowPos[xref[v] * 3 + 2]),
  );
  const N = vi.map(
    (v) => new Vector3(lowNrm[xref[v] * 3], lowNrm[xref[v] * 3 + 1], lowNrm[xref[v] * 3 + 2]),
  );
  // Tangent frame from the triangle's UV derivatives.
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
      tmp.p
        .set(0, 0, 0)
        .addScaledVector(P[0], w0)
        .addScaledVector(P[1], w1)
        .addScaledVector(P[2], w2);
      tmp.n
        .set(0, 0, 0)
        .addScaledVector(N[0], w0)
        .addScaledVector(N[1], w1)
        .addScaledVector(N[2], w2)
        .normalize();
      // Outermost hi-res surface along the low normal (a cage of CAGE metres around the low mesh), so
      // inner layers of the coat and the far side of thin parts are ignored; else the nearest point.
      let hit = null;
      tmp.ray.origin.copy(tmp.p).addScaledVector(tmp.n, CAGE);
      tmp.ray.direction.copy(tmp.n).negate();
      const rh = bvh.raycastFirst(tmp.ray, DoubleSide, 0, CAGE + MAX_DIST);
      if (rh) {
        tmp.hit.point.copy(rh.point);
        tmp.hit.faceIndex = rh.faceIndex;
        hit = tmp.hit;
      } else {
        hit = bvh.closestPointToPoint(tmp.p, tmp.hit, 0, MAX_DIST);
      }
      covered[o] = 1;
      texels++;
      partStat[part] ??= [0, 0, 0];
      partStat[part][0]++;
      const q = o * 4;
      if (!hit) {
        far++;
        partStat[part][1]++;
        normalMap[q] = 128;
        normalMap[q + 1] = 128;
        normalMap[q + 2] = 255;
        normalMap[q + 3] = 255;
        // No hi-res surface in range: use the game vertex colour so nothing is black.
        const k = xref[vi[0]];
        for (let c = 0; c < 3; c++)
          albedo[q + c] = Math.min(255, Math.max(0, Math.round(low.colours[k * 3 + c] * 255)));
        albedo[q + 3] = 255;
        continue;
      }
      const fb = faceBary(geo, hit.faceIndex, hit.point);
      const nA = geo.attributes.normal;
      tmp.hn
        .set(0, 0, 0)
        .addScaledVector(new Vector3().fromBufferAttribute(nA, fb.ia), fb.u)
        .addScaledVector(new Vector3().fromBufferAttribute(nA, fb.ib), fb.v)
        .addScaledVector(new Vector3().fromBufferAttribute(nA, fb.ic), fb.w)
        .normalize();
      // Albedo from the projected sheet colours at the hit (kept even where the normal is rejected).
      const ci = [
        colourOfGeoVertex(geo, fb.ia),
        colourOfGeoVertex(geo, fb.ib),
        colourOfGeoVertex(geo, fb.ic),
      ];
      const ws = [fb.u, fb.v, fb.w];
      for (let k = 0; k < 3; k++) {
        let s2 = 0;
        for (let j2 = 0; j2 < 3; j2++) s2 += (colour[ci[j2] * 3 + k] ?? 128) * ws[j2];
        albedo[q + k] = Math.round(Math.max(0, Math.min(255, s2 * EXPOSURE)));
      }
      albedo[q + 3] = 255;
      if (tmp.hn.dot(tmp.n) < 0.64) {
        far++;
        partStat[part][2]++;
        normalMap[q] = 128;
        normalMap[q + 1] = 128;
        normalMap[q + 2] = 255;
        normalMap[q + 3] = 255;
        continue;
      }
      // Orthonormal frame at the texel (what the runtime builds): tangent from the UV derivative made
      // perpendicular to the normal, bitangent by cross product, flipped to follow the UV's handedness.
      const To = T.clone().addScaledVector(tmp.n, -T.dot(tmp.n)).normalize();
      const Bo = tmp.n.clone().cross(To);
      if (Bo.dot(B) < 0) Bo.negate();
      const c = [tmp.hn.dot(To), tmp.hn.dot(Bo), tmp.hn.dot(tmp.n)];
      const cl = Math.hypot(c[0], c[1], c[2]) || 1;
      tiltStat[
        Math.min(
          9,
          Math.floor((Math.acos(Math.max(-1, Math.min(1, c[2] / cl))) / (Math.PI / 2)) * 10),
        )
      ]++;
      const nx = Math.max(-1, Math.min(1, c[0] / cl));
      const ny = Math.max(-1, Math.min(1, c[1] / cl));
      normalMap[q] = Math.round((nx * 0.5 + 0.5) * 255);
      normalMap[q + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      // Ambient occlusion at the hi-res hit point.
      tmp.o.copy(hit.point).addScaledVector(tmp.n, 0.012);
      const tt = tmp.hn
        .clone()
        .cross(Math.abs(tmp.hn.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0))
        .normalize();
      const bt = tmp.hn.clone().cross(tt);
      let open = 0;
      for (const d of dirs) {
        tmp.ray.origin.copy(tmp.o);
        tmp.ray.direction
          .set(0, 0, 0)
          .addScaledVector(tt, d[0])
          .addScaledVector(bt, d[1])
          .addScaledVector(tmp.hn, d[2])
          .normalize();
        if (!bvhAll.raycastFirst(tmp.ray, DoubleSide, 0, AO_DIST)) open++;
      }
      normalMap[q + 2] = Math.round((0.5 + 0.5 * (open / AO_RAYS)) * 255);
      normalMap[q + 3] = 255;
    }
}
console.log('per part [texels, no hit, bad normal]', JSON.stringify(partStat));
console.log('tilt histogram (9 degree bins)', tiltStat.join(' '));
console.log(
  `baked ${texels} texels (${far} out of range) in ${((Date.now() - t0) / 1000).toFixed(1)} s`,
);

// ---- Dilate charts so mip-mapping and bilinear taps never reach the background -----------------
function dilate(buf, passes) {
  for (let pass = 0; pass < passes; pass++) {
    const snapshot = covered.slice();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = y * W + x;
        if (snapshot[o]) continue;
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
          if (!snapshot[s]) continue;
          for (let k = 0; k < 4; k++) buf[o * 4 + k] = buf[s * 4 + k];
          covered[o] = 2;
          break;
        }
      }
  }
}
const cov0 = covered.slice();
dilate(normalMap, 6);
covered.set(cov0);
dilate(albedo, 6);
// Texels no chart reaches stay flat and neutral.
for (let o = 0; o < W * H; o++)
  if (!covered[o]) {
    normalMap.set([128, 128, 255, 255], o * 4);
    albedo.set([128, 120, 110, 255], o * 4);
  }

function writePng(path, data) {
  const png = new PNG({ width: W, height: H });
  png.data = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  writeFileSync(path, PNG.sync.write(png));
}
// Normal map: alpha forced opaque (the coverage flag stays in the log only).
for (let o = 0; o < W * H; o++) normalMap[o * 4 + 3] = 255;
writePng(join(outDir, 'warden-bake-normal-ao.png'), normalMap);
writePng(join(outDir, 'warden-bake-albedo.png'), albedo);
console.log('wrote', outDir, `${W} x ${H}`);
