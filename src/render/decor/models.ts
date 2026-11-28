import { BufferGeometry, Float32BufferAttribute, IcosahedronGeometry } from 'three';
import type { DecorKind } from './scatter';

/**
 * Procedural scenery models (art doc 1.10), each with two levels of detail. Vertex attributes:
 * `position`, `normal`, `color` (authored sRGB; the shader converts) and `aWind`, the height
 * fraction in [0, 1] that doubles as the sway weight and the ambient occlusion ramp (the foot
 * is dark and still, the crown is bright and moves). Models stand on y = 0, unit scale.
 */
export interface DecorModel {
  readonly lod0: BufferGeometry;
  readonly lod1: BufferGeometry;
}

/** Growable triangle soup. */
class Soup {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly wind: number[] = [];

  vertex(
    p: readonly [number, number, number],
    n: readonly [number, number, number],
    c: readonly [number, number, number],
    height: number,
  ): void {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.color.push(c[0], c[1], c[2]);
    this.wind.push(Math.min(1, Math.max(0, height)));
  }

  build(modelHeight: number): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    // Height fraction measured on the model, not authored, so every part agrees.
    const wind: number[] = [];
    for (let i = 0; i < this.position.length; i += 3) {
      wind.push(Math.min(1, Math.max(0, (this.position[i + 1] ?? 0) / modelHeight)));
    }
    g.setAttribute('aWind', new Float32BufferAttribute(wind, 1));
    return g;
  }
}

type Rgb = readonly [number, number, number];

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Open cone (side only) with smooth-ish normals leaning out and up; ring `segments` wide. */
function cone(
  soup: Soup,
  y0: number,
  height: number,
  radius: number,
  segments: number,
  low: Rgb,
  high: Rgb,
  tilt = 0.45,
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const nrm = (a: number): [number, number, number] => {
      const len = Math.hypot(1, tilt);
      return [Math.cos(a) / len, tilt / len, Math.sin(a) / len];
    };
    // Counter-clockwise seen from outside.
    soup.vertex([Math.cos(a0) * radius, y0, Math.sin(a0) * radius], nrm(a0), low, 0);
    soup.vertex([0, y0 + height, 0], nrm(am), high, 0);
    soup.vertex([Math.cos(a1) * radius, y0, Math.sin(a1) * radius], nrm(a1), low, 0);
  }
}

/** Tapered tube from y0 to y1, `segments` sided, flat shaded outwards. */
function tube(
  soup: Soup,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  segments: number,
  colour: Rgb,
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const n: [number, number, number] = [Math.cos(am), 0, Math.sin(am)];
    const p = (a: number, r: number, y: number): [number, number, number] => [
      Math.cos(a) * r,
      y,
      Math.sin(a) * r,
    ];
    soup.vertex(p(a0, r0, y0), n, colour, 0);
    soup.vertex(p(a0, r1, y1), n, colour, 0);
    soup.vertex(p(a1, r0, y0), n, colour, 0);
    soup.vertex(p(a1, r0, y0), n, colour, 0);
    soup.vertex(p(a0, r1, y1), n, colour, 0);
    soup.vertex(p(a1, r1, y1), n, colour, 0);
  }
}

/** Deterministic pseudo-random in [0, 1) for model shaping (no Math.random). */
function rand(i: number, seed: number): number {
  let h = Math.imul(i + 1, 0x27d4eb2d) ^ Math.imul(seed + 1, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

const BARK: Rgb = [0.27, 0.19, 0.12];
const PINE_DARK: Rgb = [0.07, 0.2, 0.12];
const PINE_LIGHT: Rgb = [0.2, 0.42, 0.2];
const LEAF_DARK: Rgb = [0.14, 0.33, 0.1];
const LEAF_LIGHT: Rgb = [0.42, 0.6, 0.2];
const ROCK_DARK: Rgb = [0.3, 0.3, 0.32];
const ROCK_LIGHT: Rgb = [0.58, 0.56, 0.52];

function conifer(tiers: number, segments: number, trunkSides: number): BufferGeometry {
  const soup = new Soup();
  tube(soup, 0, 1.4, 0.22, 0.14, trunkSides, BARK);
  for (let t = 0; t < tiers; t++) {
    const f = t / Math.max(1, tiers - 1);
    const y0 = 1.1 + f * 4.2;
    const radius = 1.65 * (1 - f * 0.68);
    const height = 2.6 - f * 0.9;
    cone(
      soup,
      y0,
      height,
      radius,
      segments,
      mix(PINE_DARK, PINE_LIGHT, f * 0.5),
      mix(PINE_DARK, PINE_LIGHT, 0.45 + f * 0.55),
    );
  }
  return soup.build(8);
}

/** Lumpy crown blob: an icosahedron pushed around, normals radial from the blob centre. */
function blob(
  soup: Soup,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  detail: number,
  seed: number,
  squash: number,
): void {
  const ico = new IcosahedronGeometry(1, detail);
  const pos = ico.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Same displacement for coincident vertices: hash the rounded position.
    const k = Math.round(x * 31) * 7919 + Math.round(y * 31) * 104729 + Math.round(z * 31);
    const r = radius * (0.82 + rand(k, seed) * 0.36);
    const px = cx + x * r;
    const py = cy + y * r * squash;
    const pz = cz + z * r;
    const light = Math.min(1, Math.max(0, y * 0.5 + 0.5));
    soup.vertex([px, py, pz], [x, y * 0.8 + 0.2, z], mix(LEAF_DARK, LEAF_LIGHT, light), 0);
  }
  ico.dispose();
}

function broadleaf(detail: number, lumps: number, trunkSides: number): BufferGeometry {
  const soup = new Soup();
  tube(soup, 0, 2.6, 0.3, 0.18, trunkSides, BARK);
  blob(soup, 0, 4.4, 0, 2.15, detail, 1, 0.9);
  const offsets: readonly (readonly [number, number, number, number])[] = [
    [1.3, 3.6, 0.5, 1.4],
    [-1.1, 3.8, -0.8, 1.45],
    [0.2, 5.0, -1.1, 1.3],
    [-0.3, 4.2, 1.5, 1.35],
  ];
  for (let i = 0; i < Math.min(lumps, offsets.length); i++) {
    const o = offsets[i]!;
    blob(soup, o[0], o[1], o[2], o[3], detail, 2 + i, 0.9);
  }
  return soup.build(6.6);
}

function rock(detail: number, seed: number): BufferGeometry {
  const ico = new IcosahedronGeometry(1, detail);
  const pos = ico.getAttribute('position');
  const soup = new Soup();
  // Flat shaded: three vertices per face share the face normal.
  for (let f = 0; f < pos.count; f += 3) {
    const pts: [number, number, number][] = [];
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(f + k);
      const y = pos.getY(f + k);
      const z = pos.getZ(f + k);
      const key = Math.round(x * 31) * 7919 + Math.round(y * 31) * 104729 + Math.round(z * 31);
      const r = 0.78 + rand(key, seed) * 0.4;
      pts.push([x * r * 1.0, Math.max(-0.15, y * r * 0.62), z * r * 1.15]);
    }
    const a = pts[0]!;
    const b = pts[1]!;
    const c = pts[2]!;
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const light = Math.min(1, Math.max(0, ny * 0.5 + 0.5));
    for (const p of pts) {
      // Lift so the rock sits on y = 0 with its lower part buried.
      soup.vertex([p[0], p[1] + 0.45, p[2]], [nx, ny, nz], mix(ROCK_DARK, ROCK_LIGHT, light), 0);
    }
  }
  ico.dispose();
  return soup.build(1.2);
}

/** Models by kind. Triangle counts: see {@link triangleCount}; targets 160/40, 130/36, 80/20. */
export function createDecorModels(): Record<DecorKind, DecorModel> {
  return {
    conifer: { lod0: conifer(6, 10, 6), lod1: conifer(3, 5, 3) },
    broadleaf: { lod0: broadleaf(1, 2, 6), lod1: broadleaf(0, 0, 3) },
    rock: { lod0: rock(1, 5), lod1: rock(0, 5) },
  };
}

export function triangleCount(geometry: BufferGeometry): number {
  return (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3;
}
