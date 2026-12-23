// Procedural tileable PBR textures for CAD exports (deterministic: seeded, no Math.random).
import { PNG } from 'pngjs';

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
// tileable value noise on an n x n lattice, bilinear-smooth
function noise(n, size, seed) {
  const r = rng(seed),
    g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const fx = (x / size) * n,
      fy = (y / size) * n;
    const x0 = Math.floor(fx),
      y0 = Math.floor(fy),
      tx = fx - x0,
      ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx),
      sy = ty * ty * (3 - 2 * ty);
    const at = (i, j) => g[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
    return (
      (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) +
      (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy
    );
  };
}
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

function encode(size, rgba) {
  const png = new PNG({ width: size, height: size });
  png.data = Buffer.from(rgba);
  return PNG.sync.write(png);
}
function normalFromHeight(size, h, strength) {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (i, j) => h[((j + size) % size) * size + ((i + size) % size)];
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength,
        dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1),
        o = (y * size + x) * 4;
      out.set(
        [
          clamp(((-dx / l) * 0.5 + 0.5) * 255),
          clamp(((dy / l) * 0.5 + 0.5) * 255),
          clamp(((1 / l) * 0.5 + 0.5) * 255),
          255,
        ],
        o,
      );
    }
  return out;
}

/** kind: stone | wood | plank | metal | canvas. Returns { albedo, normal } PNG buffers. */
export function makeTexture(kind, base, size = 512, seed = 7) {
  const r = rng(seed),
    n1 = noise(16, size, seed + 1),
    n2 = noise(64, size, seed + 2),
    n3 = noise(8, size, seed + 3);
  const h = new Float32Array(size * size);
  const px = new Uint8Array(size * size * 4);
  const [br, bg, bb] = base;
  // stone / brick layout
  const courses = 6,
    ch = size / courses;
  const blocks = [];
  for (let c = 0; c < courses; c++) {
    const row = [];
    let x = -r() * 200;
    while (x < size) {
      const w = 120 + r() * 140;
      row.push([x, x + w, 0.84 + r() * 0.3, (r() - 0.5) * 18]);
      x += w;
    }
    blocks.push(row);
  }
  const planks = 8,
    pw = size / planks,
    ptint = Array.from({ length: planks }, () => 0.85 + r() * 0.3);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let tone = 1,
        hh = 0,
        o = (y * size + x) * 4;
      const grain = n2(x, y),
        mid = n1(x, y),
        low = n3(x, y);
      let tint = 0;
      if (kind === 'stone') {
        const c = Math.min(courses - 1, Math.floor(y / ch)),
          row = blocks[c];
        const wrapX = ((x % size) + size) % size;
        let b = row.find((q) => wrapX >= q[0] && wrapX < q[1]) ?? row[row.length - 1];
        if (!row.find((q) => wrapX >= q[0] && wrapX < q[1])) b = [0, size, 1, 0];
        const ey = Math.min(y - c * ch, (c + 1) * ch - y),
          ex = Math.min(wrapX - b[0], b[1] - wrapX);
        const e = Math.min(ex, ey * 1.2);
        const mortar = e < 4,
          bevel = Math.min(1, Math.max(0, (e - 4) / 14));
        hh = mortar ? -1 : bevel * 0.6 + grain * 0.12;
        tone =
          (mortar ? 0.55 : 0.78 + bevel * 0.22) * b[2] * (0.85 + mid * 0.3) * (0.92 + grain * 0.16);
        tint = b[3];
      } else if (kind === 'plank' || kind === 'wood') {
        const p = Math.floor(x / pw),
          e = Math.min(x - p * pw, (p + 1) * pw - x);
        const gap = e < 3;
        const streak = n2(x * 0.15, y * 1.6) * 0.6 + n1(x * 0.3, y * 0.5) * 0.4;
        hh = gap ? -1 : 0.3 + streak * 0.25 + Math.min(1, e / 10) * 0.25;
        tone = (gap ? 0.4 : 1) * ptint[p % planks] * (0.78 + streak * 0.44);
      } else if (kind === 'metal') {
        const streak = n2(x * 0.2, y * 2.5),
          seam = x % (size / 4) < 3 ? -1 : 0;
        hh = seam + streak * 0.08;
        tone = (0.82 + mid * 0.2) * (0.9 + streak * 0.2) * (0.94 + grain * 0.12);
        tint = grain > 0.82 ? 14 : 0;
      } else {
        // canvas weave
        const wv = ((x >> 2) + (y >> 2)) & 1;
        hh = wv * 0.3 + grain * 0.1;
        tone = (0.88 + wv * 0.08) * (0.9 + mid * 0.2);
      }
      h[y * size + x] = hh;
      px.set(
        [
          clamp(br * tone + tint),
          clamp(bg * tone + tint * 0.8),
          clamp(bb * tone + tint * 0.6),
          255,
        ],
        o,
      );
    }
  return {
    albedo: encode(size, px),
    normal: encode(size, normalFromHeight(size, h, kind === 'stone' ? 4 : 2.5)),
  };
}
