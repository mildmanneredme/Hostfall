import { bakeClips, type Pivots, type Role } from './placeholder';
import {
  MATERIAL_CLOTH,
  MATERIAL_GLAZE,
  MATERIAL_GLOW,
  MATERIAL_METAL,
  type UnitAsset,
} from './vat';

/**
 * Procedural soldier kit (art doc 1.6): lathed, displaced and faceted primitives that carry a
 * colour, a team mask and a material class per vertex. A {@link Rig} collects parts, each
 * bound to one animation {@link Role}, and bakes them through the same clip evaluation the
 * placeholder units use, so the output is an ordinary {@link UnitAsset}.
 * Facing is -z, +x is the soldier's right, feet at y = 0.
 */
export { MATERIAL_CLOTH, MATERIAL_GLAZE, MATERIAL_GLOW, MATERIAL_METAL };

export type Rgb = readonly [number, number, number];
export type Vec3 = readonly [number, number, number];

/**
 * How the team mask is chosen: a number is the same on the whole part, `up` follows how much
 * the surface faces the sky (dorsal plates and crests, which are what a top-down camera sees).
 */
export type MaskSpec = number | 'up';

export interface Style {
  readonly colour: Rgb;
  /** Colour towards the top of the part, for a vertical gradient; defaults to `colour`. */
  readonly top?: Rgb;
  readonly mask?: MaskSpec;
  readonly material?: number;
}

/** One cross-section of a {@link Rig.loft}: height, half-widths, centre offset, and optional colour. */
export interface LoftSection {
  readonly y: number;
  readonly rx: number;
  readonly rz: number;
  readonly cx?: number;
  readonly cz?: number;
  readonly colour?: Rgb;
  readonly mask?: number;
  /** Scales the quilting ridges at this section (0 gathers the cloth smooth). */
  readonly rid?: number;
}

export interface Placement<R extends string = Role> {
  readonly role: R;
  readonly at: Vec3;
  /** Radians about x, then z, applied to the part about its own origin before `at`. */
  readonly pitch?: number;
  readonly roll?: number;
}

/** Hash noise in [-1, 1) for displacement, stable per rounded position (no Math.random). */
function noise(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(Math.round(x * 37) + 101, 0x27d4eb2d) ^
    Math.imul(Math.round(y * 37) + 211, 0x165667b1) ^
    Math.imul(Math.round(z * 37) + 307, 0x9e3779b1) ^
    Math.imul(seed + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

export class Rig<R extends string = Role> {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly surf: number[] = [];
  readonly indices: number[] = [];
  readonly roles: R[] = [];
  /** Detail mapping, three per vertex: u, v (tile units) and atlas layer (negative: none). */
  readonly uvs: number[] = [];
  /** Colour multiplier for the next vertices pushed (set by `lathe` for grooves, else 1). */
  private shade = 1;

  get triangles(): number {
    return this.indices.length / 3;
  }

  /** Adds one vertex (part space already transformed by `place`). */
  private push(p: Vec3, n: Vec3, place: Placement<R>, style: Style, t: number, uv?: Vec3): number {
    const [px, py, pz] = rotate(p, place);
    const [nx, ny, nz] = rotate(n, place);
    const len = Math.hypot(nx, ny, nz) || 1;
    const k = this.positions.length / 3;
    this.positions.push(px + place.at[0], py + place.at[1], pz + place.at[2]);
    this.normals.push(nx / len, ny / len, nz / len);
    const a = style.colour;
    const b = style.top ?? a;
    const shade = this.shade;
    this.colours.push(
      (a[0] + (b[0] - a[0]) * t) * shade,
      (a[1] + (b[1] - a[1]) * t) * shade,
      (a[2] + (b[2] - a[2]) * t) * shade,
    );
    const m = style.mask ?? 0;
    const ny01 = ny / len;
    const mask = m === 'up' ? clamp01(ny01 * 1.7 - 0.05) : m;
    this.surf.push(mask, style.material ?? MATERIAL_CLOTH);
    this.roles.push(place.role);
    if (uv) this.uvs.push(uv[0], uv[1], uv[2]);
    else this.uvs.push(0, 0, -1);
    return k;
  }

  /**
   * Surface of revolution about the part's y axis. `profile` is (radius, height) pairs from
   * the bottom up; `sx` and `sz` stretch it into an ellipse; `bulge` displaces rings by
   * deterministic noise (0 to 0.3 reads as lumpy). Closed ends (radius 0) become single triangles.
   */
  lathe(
    profile: readonly (readonly [number, number])[],
    segments: number,
    place: Placement<R>,
    style: Style,
    options: {
      sx?: number;
      sz?: number;
      bulge?: number;
      seed?: number;
      /** Radial scallop amplitude (fraction of radius) with `ridgeCount` lobes: quilted channels. */
      ridges?: number;
      ridgeCount?: number;
      /** Darkens the colour in the grooves between ridges, 0 to 1 (0.35 reads as stitched quilting). */
      grooves?: number;
    } = {},
  ): void {
    const ridges = options.ridges ?? 0;
    const ridgeCount = options.ridgeCount ?? 6;
    const grooves = options.grooves ?? 0;
    const sx = options.sx ?? 1;
    const sz = options.sz ?? 1;
    const bulge = options.bulge ?? 0;
    const seed = options.seed ?? 0;
    const rings = profile.length;
    const yMin = profile[0]![1];
    const yMax = profile[rings - 1]![1];
    const base: number[] = [];
    for (let r = 0; r < rings; r++) {
      const [radius, y] = profile[r]!;
      // Profile tangent for the normal: outwards plus the slope's up component.
      const prev = profile[Math.max(0, r - 1)]!;
      const next = profile[Math.min(rings - 1, r + 1)]!;
      const dr = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const t = yMax > yMin ? (y - yMin) / (yMax - yMin) : 0;
      const pole = radius < 1e-6;
      const count = pole ? 1 : segments;
      const first = this.positions.length / 3;
      for (let i = 0; i < count; i++) {
        const a = (i / segments) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const lobe = pole ? 0 : ridges * Math.cos(ridgeCount * a);
        const jitter = pole ? 1 : 1 + bulge * noise(ca, y, sa, seed) + lobe;
        const rr = radius * jitter;
        // Tilt the normal across a lobe (exaggerated 4x so the channels read in the lighting).
        const tilt =
          pole || ridges === 0 ? 0 : (4 * ridges * ridgeCount * Math.sin(ridgeCount * a)) / jitter;
        // Outward normal of a profile curve (r(y)): (dy, -dr) rotated into the ring.
        const nOut = pole ? 0 : dy;
        const nUp = pole ? (y >= (yMin + yMax) / 2 ? 1 : -1) : -dr;
        this.shade = pole || grooves === 0 ? 1 : 1 - (grooves * (1 - Math.cos(ridgeCount * a))) / 2;
        this.push(
          [rr * ca * sx, y, rr * sa * sz],
          [
            (nOut * (ca - tilt * sa)) / Math.max(sx, 1e-3),
            nUp,
            (nOut * (sa + tilt * ca)) / Math.max(sz, 1e-3),
          ],
          place,
          style,
          t,
        );
      }
      base.push(first);
    }
    this.shade = 1;
    for (let r = 0; r + 1 < rings; r++) {
      const lowPole = profile[r]![0] < 1e-6;
      const highPole = profile[r + 1]![0] < 1e-6;
      for (let i = 0; i < segments; i++) {
        const j = (i + 1) % segments;
        const l0 = base[r]! + (lowPole ? 0 : i);
        const l1 = base[r]! + (lowPole ? 0 : j);
        const h0 = base[r + 1]! + (highPole ? 0 : i);
        const h1 = base[r + 1]! + (highPole ? 0 : j);
        // Counter-clockwise seen from outside: angle runs +x towards +z, so up the ring is
        // (l0, h0, l1) / (l1, h0, h1).
        if (!lowPole && !highPole) {
          this.indices.push(l0, h0, l1, l1, h0, h1);
        } else if (lowPole) {
          this.indices.push(l0, h0, h1);
        } else {
          this.indices.push(l0, h0, l1);
        }
      }
    }
  }

  /**
   * Loft: a smooth skin through elliptical cross-sections stacked up the part's y axis. Each
   * section sets its own height, half-widths (`rx`, `rz`), centre offset (`cx`, `cz`) and,
   * optionally, colour and team mask, so a limb, a coat or a boot can follow a traced contour.
   * Normals come from the neighbouring rings and ring vertices, so the skin shades smoothly.
   * `pow` squares the cross-section (2 is an ellipse, 4 a rounded rectangle). `ridges`,
   * `ridgeCount` and `grooves` quilt the surface, scaled by each section's `rid` (default 1).
   */
  loft(
    sections: readonly LoftSection[],
    segments: number,
    place: Placement<R>,
    style: Style,
    options: {
      pow?: number;
      ridges?: number;
      ridgeCount?: number;
      grooves?: number;
      capBottom?: boolean;
      capTop?: boolean;
      /** Heights (bottom, top) the colour gradient runs over, so lofts that meet match. */
      gradY?: readonly [number, number];
      /**
       * Detail mapping: the atlas layer and how many tiles run round the part (an integer, so the
       * seam closes) and per metre along it. Adds a seam vertex per ring.
       */
      detail?: { layer: number; repeatU: number; repeatV: number };
    } = {},
  ): void {
    const n = sections.length;
    if (n < 2) return;
    const e = 2 / (options.pow ?? 2);
    const ridges = options.ridges ?? 0;
    const ridgeCount = options.ridgeCount ?? 8;
    const grooves = options.grooves ?? 0;
    const pts: Vec3[][] = [];
    for (let r = 0; r < n; r++) {
      const s = sections[r]!;
      const rid = s.rid ?? 1;
      const ring: Vec3[] = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const k = 1 + ridges * rid * Math.cos(ridgeCount * a);
        ring.push([
          (s.cx ?? 0) + s.rx * k * Math.sign(c) * Math.abs(c) ** e,
          s.y,
          (s.cz ?? 0) + s.rz * k * Math.sign(sn) * Math.abs(sn) ** e,
        ]);
      }
      pts.push(ring);
    }
    const yMin = options.gradY?.[0] ?? sections[0]!.y;
    const yMax = options.gradY?.[1] ?? sections[n - 1]!.y;
    const vAt: number[] = [0];
    for (let r = 1; r < n; r++) {
      const a = sections[r - 1]!;
      const b = sections[r]!;
      vAt.push(
        vAt[r - 1]! +
          Math.hypot(b.y - a.y, 0.5 * (b.rx - a.rx + (b.rz - a.rz)), (b.cz ?? 0) - (a.cz ?? 0)),
      );
    }
    const base: number[] = [];
    for (let r = 0; r < n; r++) {
      const s = sections[r]!;
      const t = yMax > yMin ? clamp01((s.y - yMin) / (yMax - yMin)) : 0;
      const a0 = style.colour;
      const b0 = style.top ?? a0;
      const colour: Rgb = s.colour ?? [
        a0[0] + (b0[0] - a0[0]) * t,
        a0[1] + (b0[1] - a0[1]) * t,
        a0[2] + (b0[2] - a0[2]) * t,
      ];
      const ringStyle: Style = {
        colour,
        mask: s.mask ?? style.mask ?? 0,
        material: style.material ?? MATERIAL_CLOTH,
      };
      base.push(this.positions.length / 3);
      const rid = s.rid ?? 1;
      const ringCount = options.detail ? segments + 1 : segments;
      const v = options.detail ? vAt[r]! * options.detail.repeatV : 0;
      for (let k = 0; k < ringCount; k++) {
        const i = k % segments;
        const p = pts[r]![i]!;
        const pn = pts[r]![(i + 1) % segments]!;
        const pp = pts[r]![(i + segments - 1) % segments]!;
        const lo = pts[Math.max(0, r - 1)]![i]!;
        const hi = pts[Math.min(n - 1, r + 1)]![i]!;
        const ta: Vec3 = [pn[0] - pp[0], pn[1] - pp[1], pn[2] - pp[2]];
        const tu: Vec3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
        // Outward normal: up-tangent crossed with the ring tangent (angle runs +x towards +z).
        const nrm: Vec3 = [
          tu[1] * ta[2] - tu[2] * ta[1],
          tu[2] * ta[0] - tu[0] * ta[2],
          tu[0] * ta[1] - tu[1] * ta[0],
        ];
        const a = (i / segments) * Math.PI * 2;
        this.shade = grooves === 0 ? 1 : 1 - (grooves * rid * (1 - Math.cos(ridgeCount * a))) / 2;
        const uv: Vec3 | undefined = options.detail
          ? [(k / segments) * options.detail.repeatU, v, options.detail.layer]
          : undefined;
        this.push(p, nrm, place, ringStyle, t, uv);
      }
    }
    this.shade = 1;
    for (let r = 0; r + 1 < n; r++) {
      for (let i = 0; i < segments; i++) {
        // With a seam vertex per ring the last quad reads it instead of wrapping to the first.
        const j = options.detail ? i + 1 : (i + 1) % segments;
        const l0 = base[r]! + i;
        const l1 = base[r]! + j;
        const h0 = base[r + 1]! + i;
        const h1 = base[r + 1]! + j;
        this.indices.push(l0, h0, l1, l1, h0, h1);
      }
    }
    const cap = (r: number, up: boolean): void => {
      const s = sections[r]!;
      const pole = this.push(
        [s.cx ?? 0, s.y, s.cz ?? 0],
        [0, up ? 1 : -1, 0],
        place,
        {
          colour: s.colour ?? style.colour,
          mask: s.mask ?? style.mask ?? 0,
          material: style.material ?? MATERIAL_CLOTH,
        },
        up ? 1 : 0,
      );
      // A cap needs its own rim vertices so the flat face does not smear the side normals.
      const rim: number[] = [];
      for (let i = 0; i < segments; i++) {
        rim.push(
          this.push(
            pts[r]![i]!,
            [0, up ? 1 : -1, 0],
            place,
            {
              colour: s.colour ?? style.colour,
              mask: s.mask ?? style.mask ?? 0,
              material: style.material ?? MATERIAL_CLOTH,
            },
            up ? 1 : 0,
          ),
        );
      }
      for (let i = 0; i < segments; i++) {
        const j = (i + 1) % segments;
        if (up) this.indices.push(rim[i]!, pole, rim[j]!);
        else this.indices.push(pole, rim[i]!, rim[j]!);
      }
    };
    if (options.capBottom) cap(0, false);
    if (options.capTop) cap(n - 1, true);
  }

  /** Ellipsoid from radii; `rings` includes both poles. */
  ellipsoid(
    radii: Vec3,
    segments: number,
    rings: number,
    place: Placement<R>,
    style: Style,
    options: { bulge?: number; seed?: number } = {},
  ): void {
    const profile: [number, number][] = [];
    for (let r = 0; r < rings; r++) {
      const phi = -Math.PI / 2 + (r / (rings - 1)) * Math.PI;
      profile.push([r === 0 || r === rings - 1 ? 0 : Math.cos(phi), Math.sin(phi) * radii[1]]);
    }
    this.lathe(profile, segments, place, style, { ...options, sx: radii[0], sz: radii[2] });
  }

  /**
   * Tapered tube with optional rounded ends (a capsule when both are on): bottom radius `r0`
   * at y0, top radius `r1` at y1.
   */
  tube(
    y0: number,
    y1: number,
    r0: number,
    r1: number,
    segments: number,
    place: Placement<R>,
    style: Style,
    options: { capBottom?: number; capTop?: number; sx?: number; sz?: number } = {},
  ): void {
    const profile: [number, number][] = [];
    if (options.capBottom) profile.push([0, y0 - options.capBottom]);
    profile.push([r0, y0], [r1, y1]);
    if (options.capTop) profile.push([0, y1 + options.capTop]);
    this.lathe(profile, segments, place, style, options);
  }

  /** Cone: a tube that closes to a point. */
  cone(
    y0: number,
    height: number,
    radius: number,
    segments: number,
    place: Placement<R>,
    style: Style,
    options: { sx?: number; sz?: number } = {},
  ): void {
    this.lathe(
      [
        [radius, y0],
        [0, y0 + height],
      ],
      segments,
      place,
      style,
      options,
    );
  }

  /**
   * Faceted box with a flat shaded face per side. `top` scales the top face's x and z
   * (a wedge when below 1), `lean` shifts it along z (negative leans forward).
   */
  box(
    size: Vec3,
    place: Placement<R>,
    style: Style,
    options: { top?: number; lean?: number; topDepth?: number } = {},
  ): void {
    const [w, h, d] = size;
    const topX = options.top ?? 1;
    const topZ = options.topDepth ?? topX;
    const lean = options.lean ?? 0;
    // Corners: bottom (y = -h/2) and top (y = +h/2), indexed by sx, sz in {-1, 1}.
    const corner = (top: boolean, ux: number, uz: number): Vec3 => [
      (ux * w * (top ? topX : 1)) / 2,
      top ? h / 2 : -h / 2,
      (uz * d * (top ? topZ : 1)) / 2 + (top ? lean : 0),
    ];
    const face = (a: Vec3, b: Vec3, c: Vec3, d4: Vec3): void => {
      const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      // The corners are listed clockwise seen from outside, so the outward normal is the
      // negated cross product and the indices below run (a, c, b).
      const n: Vec3 = [
        e1[2] * e2[1] - e1[1] * e2[2],
        e1[0] * e2[2] - e1[2] * e2[0],
        e1[1] * e2[0] - e1[0] * e2[1],
      ];
      const t = (p: Vec3): number => (h > 0 ? (p[1] + h / 2) / h : 0);
      const ia = this.push(a, n, place, style, t(a));
      const ib = this.push(b, n, place, style, t(b));
      const ic = this.push(c, n, place, style, t(c));
      const id = this.push(d4, n, place, style, t(d4));
      this.indices.push(ia, ic, ib, ia, id, ic);
    };
    const b00 = corner(false, -1, -1);
    const b10 = corner(false, 1, -1);
    const b11 = corner(false, 1, 1);
    const b01 = corner(false, -1, 1);
    const t00 = corner(true, -1, -1);
    const t10 = corner(true, 1, -1);
    const t11 = corner(true, 1, 1);
    const t01 = corner(true, -1, 1);
    face(b10, b11, t11, t10); // +x
    face(b01, b00, t00, t01); // -x
    face(b11, b01, t01, t11); // +z
    face(b00, b10, t10, t00); // -z
    face(t00, t10, t11, t01); // top
    face(b01, b11, b10, b00); // bottom
  }

  /** Bakes the rig into a unit asset. `scale` is the recipe's uniform body scale. */
  bake(this: Rig<Role>, scale: number, pivots: Pivots): UnitAsset {
    const vertexCount = this.positions.length / 3;
    if (vertexCount > 65535) throw new Error('Too many vertices for 16-bit indices');
    const s = scale;
    const positions = Float32Array.from(this.positions, (v) => v * s);
    const normals = Float32Array.from(this.normals);
    const baked = bakeClips(positions, normals, this.roles, s, pivots);
    return {
      vertexCount,
      positions,
      normals,
      indices: Uint16Array.from(this.indices),
      colours: Float32Array.from(this.colours),
      surf: Float32Array.from(this.surf),
      ...baked,
    };
  }
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function rotate(p: Vec3, place: { pitch?: number; roll?: number }): Vec3 {
  let [x, y, z] = p;
  if (place.pitch) {
    const c = Math.cos(place.pitch);
    const s = Math.sin(place.pitch);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (place.roll) {
    const c = Math.cos(place.roll);
    const s = Math.sin(place.roll);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x, y, z];
}
