import { describe, expect, it } from 'vitest';
import { CellClass, CHOKE_POINTS, OPEN_FIELD, type MapDef } from '../../data/maps';
import { createRng, rngBelow } from '../core/rng';
import { buildNavGrid, type NavGrid } from './grid';
import {
  createPathfinder,
  MAX_WAYPOINTS,
  pathPartial,
  PathStatus,
  pathLength,
  pathStatus,
  pathX,
  pathZ,
  releasePath,
  requestPath,
  stepPathfinder,
  type Pathfinder,
} from './pathfinder';

const Q = 256;

/** A 96 x 96 cell (192 m) map with a wall that has one gap, for exact reference checks. */
const SMALL: MapDef = {
  id: 'small',
  name: 'Small',
  cells: 96,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [],
  features: [
    { kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: 90, x1: 140, z1: 100 },
    { kind: CellClass.Blocked, shape: 'rect', x0: 160, z0: 90, x1: 192, z1: 100 },
    { kind: CellClass.Rough, shape: 'rect', x0: 40, z0: 20, x1: 100, z1: 60 },
  ],
  starts: [
    { x: 20, z: 20 },
    { x: 170, z: 170 },
  ],
  wellsprings: [],
};

function solve(
  p: Pathfinder,
  sx: number,
  sz: number,
  gx: number,
  gz: number,
  need = 1,
): { status: number; points: [number, number][] } {
  const h = requestPath(p, sx * Q, sz * Q, gx * Q, gz * Q, need);
  expect(h).toBeGreaterThanOrEqual(0);
  for (let t = 0; t < 400 && pathStatus(p, h) === PathStatus.Pending; t++) stepPathfinder(p);
  const status = pathStatus(p, h);
  const points: [number, number][] = [];
  for (let k = 0; k < pathLength(p, h); k++) points.push([pathX(p, h, k) / Q, pathZ(p, h, k) / Q]);
  releasePath(p, h);
  return { status, points };
}

function polylineLength(start: [number, number], pts: [number, number][]): number {
  let len = 0;
  let [x, z] = start;
  for (const [px, pz] of pts) {
    len += Math.sqrt((px - x) ** 2 + (pz - z) ** 2);
    x = px;
    z = pz;
  }
  return len;
}

/** Independent reference: plain Dijkstra over 8 neighbours with the same costs, in cell steps. */
function referenceCost(
  g: NavGrid,
  clearance: Uint8Array,
  need: number,
  a: number,
  b: number,
): number {
  const n = g.cells;
  const dist = new Float64Array(n * n).fill(Infinity);
  const done = new Uint8Array(n * n);
  dist[a] = 0;
  for (;;) {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < dist.length; i++) {
      if (!done[i] && dist[i]! < bd) {
        bd = dist[i]!;
        best = i;
      }
    }
    if (best === -1 || best === b) return best === b ? bd : Infinity;
    done[best] = 1;
    const x = best % n;
    const z = (best - x) / n;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        const m = nz * n + nx;
        if (clearance[m]! < need) continue;
        if (
          dx !== 0 &&
          dz !== 0 &&
          (clearance[z * n + nx]! < need || clearance[nz * n + x]! < need)
        )
          continue;
        const c = g.cost[m]!;
        const step = dx !== 0 && dz !== 0 ? Math.floor((c * 14) / 10) : c;
        if (dist[best]! + step < dist[m]!) dist[m] = dist[best]! + step;
      }
    }
  }
}

/** Cost of walking the polyline: each half-cell of travel costs the cost of the cell it is in. */
function walkedCost(p: Pathfinder, start: [number, number], pts: [number, number][]): number {
  const n = p.grid.cells;
  let cost = 0;
  let [x, z] = start;
  for (const [px, pz] of pts) {
    const lenCells = Math.sqrt((px - x) ** 2 + (pz - z) ** 2) / p.grid.cellM;
    const steps = Math.max(1, Math.ceil(lenCells * 2));
    for (let s = 0; s < steps; s++) {
      const cx = Math.floor((x + ((px - x) * (s + 0.5)) / steps) / p.grid.cellM);
      const cz = Math.floor((z + ((pz - z) * (s + 0.5)) / steps) / p.grid.cellM);
      cost += (p.grid.cost[cz * n + cx] ?? 10) * (lenCells / steps);
    }
    x = px;
    z = pz;
  }
  return cost;
}

describe('pathfinder', () => {
  const grid = buildNavGrid(SMALL);
  const p = createPathfinder(grid);

  it('finds a path through the gap, with every segment on clear ground', () => {
    const r = solve(p, 20, 20, 170, 170, 2);
    expect(r.status).toBe(PathStatus.Ready);
    expect(r.points.length).toBeGreaterThan(1);
    // The last waypoint is the exact destination.
    expect(r.points[r.points.length - 1]).toEqual([170, 170]);
    let [x, z] = [20, 20];
    for (const [px, pz] of r.points) {
      for (let s = 0; s <= 40; s++) {
        const sx = x + ((px - x) * s) / 40;
        const sz = z + ((pz - z) * s) / 40;
        const c = Math.floor(sz / 2) * 96 + Math.floor(sx / 2);
        expect(p.clearance[c], `(${sx.toFixed(1)}, ${sz.toFixed(1)})`).toBeGreaterThan(0);
      }
      [x, z] = [px, pz];
    }
    // It has to pass through the gap between x = 140 and 160.
    expect(r.points.some(([px, pz]) => pz > 180 || (px >= 138 && px <= 162))).toBe(true);
  });

  it('is near-optimal against an independent Dijkstra', () => {
    const rng = createRng(3);
    let checked = 0;
    for (let i = 0; i < 12; i++) {
      const a: [number, number] = [4 + rngBelow(rng, 180), 4 + rngBelow(rng, 180)];
      const b: [number, number] = [4 + rngBelow(rng, 180), 4 + rngBelow(rng, 180)];
      const ca = Math.floor(a[1] / 2) * 96 + Math.floor(a[0] / 2);
      const cb = Math.floor(b[1] / 2) * 96 + Math.floor(b[0] / 2);
      if (p.clearance[ca]! < 1 || p.clearance[cb]! < 1) continue;
      if (p.comp[0]![ca] !== p.comp[0]![cb]) continue;
      const ref = referenceCost(grid, p.clearance, 1, ca, cb);
      const r = solve(p, a[0], a[1], b[0], b[1]);
      expect(r.status).toBe(PathStatus.Ready);
      // Waypoints are string-pulled, so the walked polyline can only be shorter than the
      // grid route; it must not be more than a few percent longer in cost terms either.
      const walked = walkedCost(p, a, r.points);
      expect(
        walked,
        `case ${i}: ${a} -> ${b} ref ${ref} pts ${JSON.stringify(r.points)}`,
      ).toBeLessThanOrEqual(ref * 1.1 + 10);
      checked++;
    }
    expect(checked).toBeGreaterThan(4);
  });

  it('snaps goals inside a sealed pocket or on a wall to reachable ground', () => {
    const sealed: MapDef = {
      ...SMALL,
      features: [
        { kind: CellClass.Blocked, shape: 'rect', x0: 100, z0: 100, x1: 130, z1: 104 },
        { kind: CellClass.Blocked, shape: 'rect', x0: 100, z0: 126, x1: 130, z1: 130 },
        { kind: CellClass.Blocked, shape: 'rect', x0: 100, z0: 100, x1: 104, z1: 130 },
        { kind: CellClass.Blocked, shape: 'rect', x0: 126, z0: 100, x1: 130, z1: 130 },
      ],
    };
    const q = createPathfinder(buildNavGrid(sealed));
    // A goal inside a sealed pocket snaps to the nearest reachable ground outside it.
    const pocket = solve(q, 20, 20, 115, 115);
    expect(pocket.status).toBe(PathStatus.Ready);
    const end = pocket.points[pocket.points.length - 1]!;
    expect(end[0] < 100 || end[0] > 130 || end[1] < 100 || end[1] > 130).toBe(true);
    const onWall = solve(p, 20, 20, 100, 95);
    expect(onWall.status).toBe(PathStatus.Ready);
    const last = onWall.points[onWall.points.length - 1]!;
    expect(p.clearance[Math.floor(last[1] / 2) * 96 + Math.floor(last[0] / 2)]).toBeGreaterThan(0);
  });

  it('a wide squad (need 4) refuses a gap that a narrow one can use', () => {
    const narrow: MapDef = {
      ...SMALL,
      features: [
        { kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: 90, x1: 90, z1: 100 },
        { kind: CellClass.Blocked, shape: 'rect', x0: 100, z0: 90, x1: 192, z1: 100 },
      ],
    };
    const q = createPathfinder(buildNavGrid(narrow));
    expect(solve(q, 20, 20, 95, 150, 1).status).toBe(PathStatus.Ready);
    expect(solve(q, 20, 20, 95, 150, 4).status).toBe(PathStatus.Failed);
  });

  it('start equals goal gives a one-point path', () => {
    const r = solve(p, 30, 30, 30, 30);
    expect(r.status).toBe(PathStatus.Ready);
    expect(r.points).toEqual([[30, 30]]);
  });

  it('cancelled requests free their slot and never produce a path', () => {
    const q = createPathfinder(grid);
    const h = requestPath(q, 20 * Q, 20 * Q, 170 * Q, 170 * Q, 1);
    releasePath(q, h);
    stepPathfinder(q);
    expect(q.freeCount).toBe(256);
  });

  it('repeated runs give identical waypoints', () => {
    const a = solve(createPathfinder(grid), 15, 12, 177, 181);
    const b = solve(createPathfinder(grid), 15, 12, 177, 181);
    expect(a).toEqual(b);
  });

  it('keeps waypoint counts within the pool limit on a long map', () => {
    const big = createPathfinder(buildNavGrid(CHOKE_POINTS));
    const r = solve(big, 100, 100, 668, 668, 2);
    expect(r.status).toBe(PathStatus.Ready);
    expect(r.points.length).toBeLessThanOrEqual(MAX_WAYPOINTS);
    // Through a gap in the wall at z 372..396.
    expect(polylineLength([100, 100], r.points)).toBeLessThan(1000);
  });
});

describe('long paths', () => {
  // 31 walls one cell thick, three cells apart, each with a gap at alternating ends.
  const features: MapDef['features'][number][] = [];
  for (let w = 0; w < 30; w++) {
    const z = 12 + w * 6;
    features.push(
      w % 2 === 0
        ? { kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: z, x1: 176, z1: z + 2 }
        : { kind: CellClass.Blocked, shape: 'rect', x0: 16, z0: z, x1: 192, z1: z + 2 },
    );
  }
  const serpentine: MapDef = { ...SMALL, features };
  const q = createPathfinder(buildNavGrid(serpentine));

  it('cuts a path longer than the pool, flags it partial, and the follower can continue', () => {
    let x = 8 * Q;
    let z = 6 * Q;
    const goalX = 100 * Q;
    const goalZ = 190 * Q;
    let legs = 0;
    for (; legs < 6; legs++) {
      const h = requestPath(q, x, z, goalX, goalZ, 1);
      for (let t = 0; t < 400 && pathStatus(q, h) === PathStatus.Pending; t++) stepPathfinder(q);
      expect(pathStatus(q, h)).toBe(PathStatus.Ready);
      const n = pathLength(q, h);
      expect(n).toBeLessThanOrEqual(MAX_WAYPOINTS);
      // Every leg stays on walkable ground (sampled, need 1 means no wall cell is touched).
      let [px, pz] = [x / Q, z / Q];
      for (let k = 0; k < n; k++) {
        const [wx, wz] = [pathX(q, h, k) / Q, pathZ(q, h, k) / Q];
        for (let i = 0; i <= 40; i++) {
          const sx = px + ((wx - px) * i) / 40;
          const sz = pz + ((wz - pz) * i) / 40;
          expect(q.clearance[Math.floor(sz / 2) * 96 + Math.floor(sx / 2)]).toBeGreaterThan(0);
        }
        [px, pz] = [wx, wz];
      }
      const partial = pathPartial(q, h);
      x = pathX(q, h, n - 1);
      z = pathZ(q, h, n - 1);
      releasePath(q, h);
      if (!partial) break;
      expect(n).toBe(MAX_WAYPOINTS);
    }
    expect(legs).toBeGreaterThan(0); // the first leg was partial
    expect([x, z]).toEqual([goalX, goalZ]);
  });
});

describe('request queue and budget', () => {
  it('spreads 200 simultaneous requests over ticks within the node budget', () => {
    const p = createPathfinder(buildNavGrid(CHOKE_POINTS));
    const rng = createRng(77);
    const handles: number[] = [];
    for (let i = 0; i < 200; i++) {
      const h = requestPath(
        p,
        (20 + rngBelow(rng, 300)) * Q,
        (20 + rngBelow(rng, 300)) * Q,
        (450 + rngBelow(rng, 300)) * Q,
        (450 + rngBelow(rng, 300)) * Q,
        1 + (i % 3),
      );
      expect(h).toBeGreaterThanOrEqual(0);
      handles.push(h);
    }
    let ticks = 0;
    let worst = 0;
    while (handles.some((h) => pathStatus(p, h) === PathStatus.Pending) && ticks < 400) {
      const spent = stepPathfinder(p);
      worst = Math.max(worst, spent);
      ticks++;
    }
    expect(handles.every((h) => pathStatus(p, h) === PathStatus.Ready)).toBe(true);
    expect(worst).toBeLessThanOrEqual(p.nodeBudget + 8); // one search may overshoot by a pop
    expect(ticks).toBeGreaterThan(1); // it really was spread out
  });

  it('a full pool refuses new requests', () => {
    const p = createPathfinder(buildNavGrid(OPEN_FIELD));
    let last = 0;
    for (let i = 0; i < 300; i++) last = requestPath(p, Q, Q, 100 * Q, 100 * Q, 1);
    expect(last).toBe(-1);
  });
});
