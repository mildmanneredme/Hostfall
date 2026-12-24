// Mesh helpers shared with build.mjs (copied verbatim so build.mjs stays untouched while other threads edit it).
// readStl: binary STL -> Float32Array of triangle corners. weld: merge corners. creaseNormals: split normals at a crease angle.
import { readFileSync } from 'node:fs';

export function readStl(path) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(80);
  const pos = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50 + 12;
    for (let k = 0; k < 9; k++) pos[i * 9 + k] = b.readFloatLE(o + k * 4);
  }
  return pos;
}

export function weld(pos, eps) {
  const map = new Map();
  const verts = [];
  const idx = new Uint32Array(pos.length / 3);
  for (let i = 0; i < idx.length; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2];
    const key = `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`;
    let v = map.get(key);
    if (v === undefined) {
      v = verts.length / 3;
      verts.push(x, y, z);
      map.set(key, v);
    }
    idx[i] = v;
  }
  return { verts: new Float32Array(verts), idx };
}

export function creaseNormals(verts, idx, creaseDeg) {
  const nt = idx.length / 3;
  const fn = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = idx[t * 3] * 3,
      b = idx[t * 3 + 1] * 3,
      c = idx[t * 3 + 2] * 3;
    const ux = verts[b] - verts[a],
      uy = verts[b + 1] - verts[a + 1],
      uz = verts[b + 2] - verts[a + 2];
    const vx = verts[c] - verts[a],
      vy = verts[c + 1] - verts[a + 1],
      vz = verts[c + 2] - verts[a + 2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    fn.set([nx / l, ny / l, nz / l], t * 3);
  }
  const byVert = new Map();
  for (let t = 0; t < nt; t++)
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      if (!byVert.has(v)) byVert.set(v, []);
      byVert.get(v).push(t);
    }
  const cosT = Math.cos((creaseDeg * Math.PI) / 180);
  const P = new Float32Array(idx.length * 3),
    N = new Float32Array(idx.length * 3);
  for (let t = 0; t < nt; t++)
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      let sx = 0,
        sy = 0,
        sz = 0;
      for (const u of byVert.get(v)) {
        const d =
          fn[u * 3] * fn[t * 3] + fn[u * 3 + 1] * fn[t * 3 + 1] + fn[u * 3 + 2] * fn[t * 3 + 2];
        if (d >= cosT) {
          sx += fn[u * 3];
          sy += fn[u * 3 + 1];
          sz += fn[u * 3 + 2];
        }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      const o = t * 3 + k;
      P.set(verts.subarray(v * 3, v * 3 + 3), o * 3);
      N.set([sx / l, sy / l, sz / l], o * 3);
    }
  return { P, N };
}

export const hex = (h) =>
  [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2)).concat(1);
