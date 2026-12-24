// Turns CAD exports (binary STL, one per material part, mm, Z up) into one game-ready GLB (metres, Y up).
// Usage: node build.mjs config.json out.glb
// Config: { "name", "parts": [{ "file", "name", "color", "roughness", "metalness", "tris", "crease", "lift": [x,y,z] mm, "team": bool }] }
// Per part: weld, simplify to the triangle target (meshoptimizer), recompute normals split at the crease angle.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { makeTexture } from './textures.mjs';

const [cfgPath, outPath] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const base = dirname(resolve(cfgPath));
await MeshoptSimplifier.ready;

function readStl(path) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(80);
  const pos = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50 + 12;
    for (let k = 0; k < 9; k++) pos[i * 9 + k] = b.readFloatLE(o + k * 4);
  }
  return pos;
}

function weld(pos, eps) {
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

function creaseNormals(verts, idx, creaseDeg) {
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

const hex = (h) =>
  [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2)).concat(1);
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene(cfg.name);
const report = [];
for (const part of cfg.parts) {
  const raw = readStl(resolve(base, part.file));
  const lift = part.lift ?? [0, 0, 0];
  // CAD mm, Z up -> metres, Y up: (x, y, z) -> (x, z, -y)
  const m = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) {
    // "rotZ180": the CAD model faces +Y; turn it half a turn about Z so it faces -Y like the other models here
    const rz = cfg.rotZ180 ? -1 : 1;
    const x = rz * (raw[i] + lift[0]),
      y = rz * (raw[i + 1] + lift[1]),
      z = raw[i + 2] + lift[2];
    m[i] = x * 0.001;
    m[i + 1] = z * 0.001;
    m[i + 2] = -y * 0.001;
  }
  const { verts, idx } = weld(m, 1e-5);
  let tris = idx.length / 3,
    outIdx = idx;
  const target = Math.min(part.tris ?? tris, tris);
  if (target < tris) {
    const [s] = MeshoptSimplifier.simplify(idx, verts, 3, target * 3, part.error ?? 0.01, []);
    outIdx = s;
  }
  const { P, N } = creaseNormals(verts, outIdx, part.crease ?? 35);
  // box-projected UVs from the face's dominant axis, one tile per part.tile metres
  const tile = part.tile ?? 2;
  const UV = new Float32Array((P.length / 3) * 2);
  for (let t = 0; t < P.length / 9; t++) {
    const nx = Math.abs(N[t * 9] + N[t * 9 + 3] + N[t * 9 + 6]),
      ny = Math.abs(N[t * 9 + 1] + N[t * 9 + 4] + N[t * 9 + 7]),
      nz = Math.abs(N[t * 9 + 2] + N[t * 9 + 5] + N[t * 9 + 8]);
    for (let k = 0; k < 3; k++) {
      const o = (t * 3 + k) * 3,
        x = P[o],
        y = P[o + 1],
        z = P[o + 2];
      const [u, v] = nx >= ny && nx >= nz ? [z, y] : nz >= ny ? [x, y] : [x, z];
      UV[(t * 3 + k) * 2] = u / tile;
      UV[(t * 3 + k) * 2 + 1] = -v / tile;
    }
  }
  const mat = doc
    .createMaterial(part.material ?? part.name)
    .setBaseColorFactor(part.texture ? [1, 1, 1, 1] : hex(part.color))
    .setRoughnessFactor(part.roughness ?? 0.8)
    .setMetallicFactor(part.metalness ?? 0)
    .setExtras({ team: !!part.team });
  if (part.texture) {
    const base = [1, 3, 5].map((i) => parseInt(part.color.slice(i, i + 2), 16));
    const tex = makeTexture(part.texture, base, 512, part.seed ?? 7);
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
  const prim = doc
    .createPrimitive()
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(UV).setBuffer(buf))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(N).setBuffer(buf))
    .setMaterial(mat);
  const mesh = doc.createMesh(part.name).addPrimitive(prim);
  scene.addChild(doc.createNode(part.name).setMesh(mesh));
  report.push({ part: part.name, sourceTris: tris, outTris: outIdx.length / 3 });
}
await new NodeIO().write(outPath, doc);
const total = report.reduce((a, r) => a + r.outTris, 0);
console.log(JSON.stringify({ name: cfg.name, total, parts: report }, null, 1));
