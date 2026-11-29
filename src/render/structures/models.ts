import { BufferGeometry, Float32BufferAttribute } from 'three';

/**
 * Procedural structure models (art doc 1.10, placeholders until imported models arrive). Every
 * model stands on y = 0 and is authored for a footprint radius of 1 unit: the renderer scales
 * it by the structure's footprint radius in metres. Vertex attributes: `position`, `normal`,
 * `color` (authored sRGB, the shader converts) and `aPart`: 0 body, 1 team colour (roofs and
 * cloth: the authored colour only carries shading), 2 window (lit while the structure is
 * producing).
 */
export const PART_BODY = 0;
export const PART_TEAM = 1;
export const PART_WINDOW = 2;

type Rgb = readonly [number, number, number];
type V3 = readonly [number, number, number];

const STONE: Rgb = [0.5, 0.48, 0.44];
const STONE_DARK: Rgb = [0.34, 0.32, 0.3];
const TIMBER: Rgb = [0.42, 0.3, 0.2];
const PLASTER: Rgb = [0.72, 0.66, 0.55];
const IRON: Rgb = [0.26, 0.27, 0.3];
const ROOF: Rgb = [0.8, 0.8, 0.8];
const GLASS: Rgb = [0.95, 0.75, 0.35];

/** Growable triangle soup with flat or smooth normals. */
class Soup {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly part: number[] = [];

  private tri(a: V3, b: V3, c: V3, n: V3, col: Rgb, part: number): void {
    for (const p of [a, b, c]) {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(n[0], n[1], n[2]);
      this.color.push(col[0], col[1], col[2]);
      this.part.push(part);
    }
  }

  /** Quad a, b, c, d counter-clockwise seen from outside; flat normal. */
  quad(a: V3, b: V3, c: V3, d: V3, col: Rgb, part: number): void {
    const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v: V3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const nn: V3 = [n[0] / l, n[1] / l, n[2] / l];
    this.tri(a, b, c, nn, col, part);
    this.tri(a, c, d, nn, col, part);
  }

  /** Axis-aligned box centred at (cx, y0 + sy / 2, cz); the bottom face is left out. */
  box(cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, col: Rgb, part = 0) {
    const x0 = cx - sx / 2;
    const x1 = cx + sx / 2;
    const z0 = cz - sz / 2;
    const z1 = cz + sz / 2;
    const y1 = y0 + sy;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, part); // +z
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, part); // -z
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, part); // +x
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, part); // -x
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col, part); // top
  }

  /** Gable roof over a rectangle, ridge along x; eaves at y0, ridge `rise` higher. */
  gable(cx: number, y0: number, cz: number, sx: number, sz: number, rise: number, col: Rgb) {
    const x0 = cx - sx / 2;
    const x1 = cx + sx / 2;
    const z0 = cz - sz / 2;
    const z1 = cz + sz / 2;
    const r = y0 + rise;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, r, cz], [x0, r, cz], col, PART_TEAM);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, r, cz], [x1, r, cz], col, PART_TEAM);
    this.tri([x1, y0, z1], [x1, y0, z0], [x1, r, cz], [1, 0, 0], STONE, PART_BODY);
    this.tri([x0, y0, z0], [x0, y0, z1], [x0, r, cz], [-1, 0, 0], STONE, PART_BODY);
  }

  /** Closed cylinder (or tapered cone when `topR` is small) with smooth side normals. */
  cylinder(
    cx: number,
    y0: number,
    cz: number,
    r0: number,
    topR: number,
    h: number,
    col: Rgb,
    part = 0,
    segments = 8,
  ) {
    const slope = (r0 - topR) / h;
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const n0: V3 = [c0, slope, s0];
      const n1: V3 = [c1, slope, s1];
      const norm = (n: V3): V3 => {
        const l = Math.hypot(n[0], n[1], n[2]);
        return [n[0] / l, n[1] / l, n[2] / l];
      };
      const p = (c: number, s: number, rad: number, y: number): V3 => [
        cx + c * rad,
        y,
        cz + s * rad,
      ];
      const b0 = p(c0, s0, r0, y0);
      const b1 = p(c1, s1, r0, y0);
      const t0 = p(c0, s0, topR, y0 + h);
      const t1 = p(c1, s1, topR, y0 + h);
      // Counter-clockwise from outside is b1, b0, t0 here (angle runs x towards z).
      const nn0 = norm(n0);
      const nn1 = norm(n1);
      for (const [pa, na] of [
        [b1, nn1],
        [b0, nn0],
        [t0, nn0],
        [b1, nn1],
        [t0, nn0],
        [t1, nn1],
      ] as const) {
        this.position.push(pa[0], pa[1], pa[2]);
        this.normal.push(na[0], na[1], na[2]);
        this.color.push(col[0], col[1], col[2]);
        this.part.push(part);
      }
      if (topR > 0.001) {
        const c: V3 = [cx, y0 + h, cz];
        this.tri(t1, t0, c, [0, 1, 0], col, part);
      }
    }
  }

  build(height: number): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    g.setAttribute('aPart', new Float32BufferAttribute(this.part, 1));
    const frac: number[] = [];
    for (let i = 0; i < this.position.length; i += 3) {
      frac.push(Math.min(1, Math.max(0, (this.position[i + 1] ?? 0) / height)));
    }
    g.setAttribute('aHeight', new Float32BufferAttribute(frac, 1));
    return g;
  }
}

/** The command fortress: curtain walls, four corner towers and a tall central keep. */
function bastion(): BufferGeometry {
  const s = new Soup();
  s.box(0, 0, 0, 2.0, 0.5, 2.0, STONE);
  s.box(0, 0.5, 0, 1.5, 0.08, 1.5, STONE_DARK);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      s.cylinder(sx * 0.9, 0, sz * 0.9, 0.3, 0.27, 0.95, STONE);
      s.cylinder(sx * 0.9, 0.95, sz * 0.9, 0.36, 0.0, 0.35, ROOF, PART_TEAM);
    }
  }
  s.box(0, 0.58, 0, 0.9, 0.55, 0.9, PLASTER);
  s.box(0.46, 0.8, 0, 0.02, 0.18, 0.3, GLASS, PART_WINDOW);
  s.box(-0.46, 0.8, 0, 0.02, 0.18, 0.3, GLASS, PART_WINDOW);
  s.gable(0, 1.13, 0, 1.0, 1.0, 0.45, ROOF);
  s.box(0, 1.58, 0, 0.04, 0.5, 0.04, TIMBER);
  s.box(0.2, 1.9, 0, 0.36, 0.2, 0.02, ROOF, PART_TEAM);
  return s.build(2.1);
}

/** Barracks: a long timber hall under a team-coloured roof, with a lit doorway. */
function muster(): BufferGeometry {
  const s = new Soup();
  s.box(0, 0, 0, 1.7, 0.42, 0.9, PLASTER);
  s.box(0, 0, 0.455, 0.3, 0.3, 0.02, GLASS, PART_WINDOW);
  s.box(0.55, 0.12, 0.455, 0.2, 0.16, 0.02, GLASS, PART_WINDOW);
  s.box(-0.55, 0.12, 0.455, 0.2, 0.16, 0.02, GLASS, PART_WINDOW);
  s.gable(0, 0.42, 0, 1.9, 1.1, 0.5, ROOF);
  s.box(0.9, 0, -0.7, 0.04, 0.3, 0.04, TIMBER);
  s.box(-0.9, 0, -0.7, 0.04, 0.3, 0.04, TIMBER);
  s.box(0, 0.22, -0.7, 1.84, 0.03, 0.03, TIMBER);
  return s.build(1.0);
}

/** Stables: a wide, low hall with an open paddock rail in front. */
function stables(): BufferGeometry {
  const s = new Soup();
  s.box(0, 0, -0.25, 1.9, 0.4, 0.9, TIMBER);
  s.gable(0, 0.4, -0.25, 2.1, 1.2, 0.4, ROOF);
  s.box(-0.5, 0, 0.205, 0.4, 0.3, 0.02, GLASS, PART_WINDOW);
  s.box(0.5, 0, 0.205, 0.4, 0.3, 0.02, GLASS, PART_WINDOW);
  for (let i = -3; i <= 3; i++) s.box(i * 0.3, 0, 0.75, 0.04, 0.28, 0.04, TIMBER);
  s.box(0, 0.16, 0.75, 1.84, 0.03, 0.03, TIMBER);
  s.box(0, 0.26, 0.75, 1.84, 0.03, 0.03, TIMBER);
  return s.build(0.9);
}

/** Foundry: a heavy stone shop with a tall chimney and a glowing furnace mouth. */
function foundry(): BufferGeometry {
  const s = new Soup();
  s.box(0, 0, 0, 1.6, 0.6, 1.2, STONE);
  s.box(0, 0.6, 0, 1.7, 0.06, 1.3, STONE_DARK);
  s.gable(0, 0.66, 0, 1.7, 1.3, 0.32, ROOF);
  s.cylinder(-0.55, 0.0, -0.3, 0.2, 0.15, 1.4, IRON);
  s.cylinder(-0.55, 1.4, -0.3, 0.17, 0.17, 0.08, STONE_DARK);
  s.box(0.2, 0.05, 0.605, 0.5, 0.3, 0.02, GLASS, PART_WINDOW);
  s.box(0.8, 0, 0.9, 0.3, 0.2, 0.3, IRON);
  return s.build(1.5);
}

/** Depot: two low storehouses and a stack of crates; the Flux hub, kept small and readable. */
function depot(): BufferGeometry {
  const s = new Soup();
  s.box(-0.25, 0, -0.1, 1.2, 0.4, 1.0, PLASTER);
  s.gable(-0.25, 0.4, -0.1, 1.3, 1.1, 0.35, ROOF);
  s.box(-0.25, 0, 0.405, 0.3, 0.26, 0.02, GLASS, PART_WINDOW);
  s.box(0.75, 0, 0.3, 0.4, 0.3, 0.4, TIMBER);
  s.box(0.75, 0.3, 0.3, 0.3, 0.24, 0.3, TIMBER);
  s.box(0.65, 0, -0.5, 0.35, 0.22, 0.35, TIMBER);
  s.cylinder(0.85, 0, -0.5, 0.15, 0.15, 0.3, IRON);
  return s.build(0.8);
}

/** Watchtower: a slim stone tower, a timber gallery and a team-coloured spire. */
function watchtower(): BufferGeometry {
  const s = new Soup();
  s.cylinder(0, 0, 0, 0.55, 0.4, 1.8, STONE, 0, 8);
  s.cylinder(0, 1.8, 0, 0.62, 0.62, 0.18, TIMBER, 0, 8);
  s.box(0.0, 1.98, 0.0, 0.5, 0.2, 0.5, TIMBER);
  s.box(0.0, 2.05, 0.255, 0.18, 0.1, 0.02, GLASS, PART_WINDOW);
  s.cylinder(0, 2.18, 0, 0.55, 0.0, 0.55, ROOF, PART_TEAM, 8);
  return s.build(2.8);
}

/** Fallback: a plain hall, so an unlisted mesh name still draws something sensible. */
function hall(): BufferGeometry {
  const s = new Soup();
  s.box(0, 0, 0, 1.6, 0.45, 1.1, PLASTER);
  s.gable(0, 0.45, 0, 1.8, 1.3, 0.45, ROOF);
  s.box(0, 0, 0.555, 0.3, 0.28, 0.02, GLASS, PART_WINDOW);
  return s.build(1.0);
}

const BUILDERS: Readonly<Record<string, () => BufferGeometry>> = {
  bastion,
  keep: bastion,
  muster,
  stables,
  foundry,
  depot,
  watchtower,
};

/** Mesh names this file draws on purpose; anything else falls back to a hall. */
export const STRUCTURE_MESHES: readonly string[] = Object.keys(BUILDERS);

/** The geometry for a `render.mesh` name (a fresh one per call; the caller owns it). */
export function structureModel(mesh: string): BufferGeometry {
  return (BUILDERS[mesh] ?? hall)();
}
