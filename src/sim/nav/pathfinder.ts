import { COST_BLOCKED, type NavGrid } from './grid';

/**
 * Squad pathfinding (docs/03 4.4): A* on the nav grid with clearance for squad width,
 * guided by a coarse sector pass so long paths stay cheap, behind a request queue with a
 * per-tick node budget. One search runs at a time and resumes across ticks, so cost per tick is
 * bounded no matter how many squads ask. Everything is preallocated; the tick allocates nothing.
 */

/** Widest squad class: the path keeps this many cells clear of walls (1 = just passable). */
export const MAX_NEED = 4;
/** Sector edge in cells for the coarse pass. */
export const SECTOR = 16;
/** Waypoints kept per path. A longer path is cut here and flagged partial. */
export const MAX_WAYPOINTS = 48;
/** Path slots in the pool. */
export const PATH_SLOTS = 256;
/** Queued requests waiting for the search. */
export const QUEUE_CAPACITY = 512;

export const PathStatus = { Free: 0, Pending: 1, Ready: 2, Failed: 3, Cancelled: 4 } as const;
export type PathStatus = (typeof PathStatus)[keyof typeof PathStatus];

const DIAG = 14;
const NONE = -1;

export interface Pathfinder {
  readonly grid: NavGrid;
  /** Chebyshev distance to the nearest blocked cell or map edge; 0 on blocked cells. */
  readonly clearance: Uint8Array;
  /** Connected component label per cell, per need (index need - 1); 0 for unwalkable cells. */
  readonly comp: readonly Int32Array[];
  readonly sectors: number;
  /** Per sector, bit 0..3 = a walkable crossing exists to the north, east, south, west sector. */
  readonly sectorLinks: Uint8Array;

  // Search scratch, reused for every search.
  readonly g: Int32Array;
  readonly f: Int32Array;
  readonly parent: Int32Array;
  readonly seen: Uint32Array;
  readonly closed: Uint32Array;
  readonly heap: Int32Array;
  readonly heapPos: Int32Array;
  heapSize: number;
  stamp: number;
  readonly sectorAllowed: Uint32Array;
  sectorStamp: number;
  readonly sg: Int32Array;
  readonly sparent: Int32Array;
  readonly sseen: Uint32Array;
  readonly sclosed: Uint32Array;
  readonly sheap: Int32Array;
  readonly sheapId: Int32Array;
  sheapSize: number;
  sStartX: number;
  sStartZ: number;
  sGoalX: number;
  sGoalZ: number;
  readonly chain: Int32Array;

  // Active search.
  active: boolean;
  activeHandle: number;
  activeNeed: number;
  activeGoal: number;
  activeGoalX: number;
  activeGoalZ: number;
  /** 2 = route sectors only, 1 = route plus neighbours, 0 = whole map. Widens when a search fails. */
  restrictLevel: number;
  activeStart: number;
  startCol: number;
  startRow: number;
  goalCol: number;
  goalRow: number;
  expanded: number;

  // Request queue (ring) and path pool.
  readonly qHandle: Int32Array;
  qHead: number;
  qTail: number;
  readonly reqStartX: Int32Array;
  readonly reqStartZ: Int32Array;
  readonly reqGoalX: Int32Array;
  readonly reqGoalZ: Int32Array;
  readonly reqNeed: Uint8Array;
  readonly status: Uint8Array;
  readonly waypointCount: Uint8Array;
  /** Index of the waypoint the follower is heading for. */
  readonly cursor: Uint8Array;
  /** 1 when the path was cut at MAX_WAYPOINTS and the goal was not reached. */
  readonly partial: Uint8Array;
  /** `PATH_SLOTS * MAX_WAYPOINTS * 2` Q8 world coordinates (x, z per waypoint). */
  readonly waypoints: Int32Array;
  readonly freeSlots: Int32Array;
  freeCount: number;

  /** Node expansions allowed per `stepPathfinder` call. */
  nodeBudget: number;
  /** Lifetime counters for tests and the profiler. */
  totalExpanded: number;
  completed: number;
}

// ---------- construction ----------

function computeClearance(g: NavGrid): Uint8Array {
  const n = g.cells;
  const c = new Uint8Array(n * n);
  const BIG = 255;
  for (let i = 0; i < c.length; i++) c[i] = g.cost[i] === COST_BLOCKED ? 0 : BIG;
  const at = (x: number, z: number): number =>
    x < 0 || z < 0 || x >= n || z >= n ? 0 : c[z * n + x]!;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      if (c[i] === 0) continue;
      const m = Math.min(at(x - 1, z), at(x, z - 1), at(x - 1, z - 1), at(x + 1, z - 1)) + 1;
      if (m < c[i]!) c[i] = m;
    }
  }
  for (let z = n - 1; z >= 0; z--) {
    for (let x = n - 1; x >= 0; x--) {
      const i = z * n + x;
      if (c[i] === 0) continue;
      const m = Math.min(at(x + 1, z), at(x, z + 1), at(x + 1, z + 1), at(x - 1, z + 1)) + 1;
      if (m < c[i]!) c[i] = m;
    }
  }
  return c;
}

function labelComponents(g: NavGrid, clearance: Uint8Array, need: number): Int32Array {
  const n = g.cells;
  const label = new Int32Array(n * n);
  const queue = new Int32Array(n * n);
  let next = 0;
  for (let s = 0; s < label.length; s++) {
    if (label[s] !== 0 || clearance[s]! < need) continue;
    next++;
    let head = 0;
    let tail = 0;
    label[s] = next;
    queue[tail++] = s;
    while (head < tail) {
      const c = queue[head++]!;
      const x = c % n;
      const z = (c - x) / n;
      for (let d = 0; d < 8; d++) {
        const dx = DX[d]!;
        const dz = DZ[d]!;
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        const m = nz * n + nx;
        if (label[m] !== 0 || clearance[m]! < need) continue;
        if (dx !== 0 && dz !== 0) {
          // No corner cutting.
          if (clearance[z * n + nx]! < need || clearance[nz * n + x]! < need) continue;
        }
        label[m] = next;
        queue[tail++] = m;
      }
    }
  }
  return label;
}

const DX = [0, 1, 0, -1, 1, 1, -1, -1];
const DZ = [-1, 0, 1, 0, -1, 1, 1, -1];

function computeSectorLinks(g: NavGrid, clearance: Uint8Array, sectors: number): Uint8Array {
  const n = g.cells;
  const links = new Uint8Array(sectors * sectors);
  for (let sz = 0; sz < sectors; sz++) {
    for (let sx = 0; sx < sectors; sx++) {
      let bits = 0;
      // East: last column of this sector against first column of the next.
      if (sx + 1 < sectors) {
        const x = (sx + 1) * SECTOR - 1;
        for (let z = sz * SECTOR; z < Math.min(n, (sz + 1) * SECTOR); z++) {
          if (clearance[z * n + x]! > 0 && clearance[z * n + x + 1]! > 0) {
            bits |= 2;
            break;
          }
        }
      }
      if (sz + 1 < sectors) {
        const z = (sz + 1) * SECTOR - 1;
        for (let x = sx * SECTOR; x < Math.min(n, (sx + 1) * SECTOR); x++) {
          if (clearance[z * n + x]! > 0 && clearance[(z + 1) * n + x]! > 0) {
            bits |= 4;
            break;
          }
        }
      }
      links[sz * sectors + sx]! |= bits;
      // Mirror onto the neighbours so each sector knows all four directions.
      if (bits & 2) links[sz * sectors + sx + 1]! |= 8;
      if (bits & 4) links[(sz + 1) * sectors + sx]! |= 1;
    }
  }
  return links;
}

export function createPathfinder(grid: NavGrid): Pathfinder {
  const cells = grid.cells * grid.cells;
  const sectors = Math.ceil(grid.cells / SECTOR);
  const clearance = computeClearance(grid);
  const comp: Int32Array[] = [];
  for (let need = 1; need <= MAX_NEED; need++) comp.push(labelComponents(grid, clearance, need));
  const freeSlots = new Int32Array(PATH_SLOTS);
  for (let i = 0; i < PATH_SLOTS; i++) freeSlots[i] = PATH_SLOTS - 1 - i;
  return {
    grid,
    clearance,
    comp,
    sectors,
    sectorLinks: computeSectorLinks(grid, clearance, sectors),
    g: new Int32Array(cells),
    f: new Int32Array(cells),
    parent: new Int32Array(cells),
    seen: new Uint32Array(cells),
    closed: new Uint32Array(cells),
    heap: new Int32Array(cells),
    heapPos: new Int32Array(cells),
    heapSize: 0,
    stamp: 0,
    sectorAllowed: new Uint32Array(sectors * sectors),
    sectorStamp: 0,
    sg: new Int32Array(sectors * sectors),
    sparent: new Int32Array(sectors * sectors),
    sseen: new Uint32Array(sectors * sectors),
    sclosed: new Uint32Array(sectors * sectors),
    sheap: new Int32Array(sectors * sectors * 4 + 8),
    sheapId: new Int32Array(sectors * sectors * 4 + 8),
    sheapSize: 0,
    sStartX: 0,
    sStartZ: 0,
    sGoalX: 0,
    sGoalZ: 0,
    chain: new Int32Array(cells),
    active: false,
    activeHandle: NONE,
    activeNeed: 1,
    activeGoal: NONE,
    activeGoalX: 0,
    activeGoalZ: 0,
    restrictLevel: 0,
    activeStart: NONE,
    startCol: 0,
    startRow: 0,
    goalCol: 0,
    goalRow: 0,
    expanded: 0,
    qHandle: new Int32Array(QUEUE_CAPACITY),
    qHead: 0,
    qTail: 0,
    reqStartX: new Int32Array(PATH_SLOTS),
    reqStartZ: new Int32Array(PATH_SLOTS),
    reqGoalX: new Int32Array(PATH_SLOTS),
    reqGoalZ: new Int32Array(PATH_SLOTS),
    reqNeed: new Uint8Array(PATH_SLOTS),
    status: new Uint8Array(PATH_SLOTS),
    waypointCount: new Uint8Array(PATH_SLOTS),
    cursor: new Uint8Array(PATH_SLOTS),
    partial: new Uint8Array(PATH_SLOTS),
    waypoints: new Int32Array(PATH_SLOTS * MAX_WAYPOINTS * 2),
    freeSlots,
    freeCount: PATH_SLOTS,
    nodeBudget: 3000,
    totalExpanded: 0,
    completed: 0,
  };
}

// ---------- helpers ----------

function cellQ8(p: Pathfinder): number {
  return p.grid.cellM * 256;
}

function clampCell(p: Pathfinder, v: number): number {
  return v < 0 ? 0 : v >= p.grid.cells ? p.grid.cells - 1 : v;
}

/** Cell index of a Q8 position, clamped into the map. */
export function pathCellOf(p: Pathfinder, x: number, z: number): number {
  const q = cellQ8(p);
  return clampCell(p, Math.floor(z / q)) * p.grid.cells + clampCell(p, Math.floor(x / q));
}

function centreX(p: Pathfinder, cell: number): number {
  const q = cellQ8(p);
  return (cell % p.grid.cells) * q + (q >> 1);
}

function centreZ(p: Pathfinder, cell: number): number {
  const q = cellQ8(p);
  return Math.floor(cell / p.grid.cells) * q + (q >> 1);
}

function cellFits(p: Pathfinder, c: number, need: number, wantComp: number): boolean {
  return p.clearance[c]! >= need && (wantComp < 0 || p.comp[need - 1]![c] === wantComp);
}

/** Nearest cell (by squared distance, ties to the lower index) that fits `need` and, if wanted, `comp`. */
function snapCell(p: Pathfinder, cell: number, need: number, wantComp: number): number {
  const n = p.grid.cells;
  if (cellFits(p, cell, need, wantComp)) return cell;
  const cx = cell % n;
  const cz = (cell - cx) / n;
  let best = NONE;
  let bestD = 0x7fffffff;
  for (let r = 1; r <= 32; r++) {
    if (best !== NONE && r * r > bestD) break;
    for (let dz = -r; dz <= r; dz++) {
      const z = cz + dz;
      if (z < 0 || z >= n) continue;
      const edge = dz === -r || dz === r;
      for (let dx = -r; dx <= r; dx += edge ? 1 : 2 * r) {
        const x = cx + dx;
        if (x < 0 || x >= n) continue;
        const c = z * n + x;
        if (!cellFits(p, c, need, wantComp)) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
    }
  }
  return best;
}

/** Twice the area of the triangle (start, goal, cell): how far a cell sits off the straight line. */
function lineOffset(p: Pathfinder, cell: number): number {
  const n = p.grid.cells;
  const x = cell % n;
  const z = (cell - x) / n;
  const v = (x - p.goalCol) * (p.startRow - p.goalRow) - (p.startCol - p.goalCol) * (z - p.goalRow);
  return v < 0 ? -v : v;
}

// Indexed binary min-heap on the fine grid, ordered by f, then deeper g, then cell.
function less(p: Pathfinder, a: number, b: number): boolean {
  const fa = p.f[a]!;
  const fb = p.f[b]!;
  if (fa !== fb) return fa < fb;
  // Equal f: prefer the node nearer the straight start-goal line (cross product), then the
  // deeper one. Without this A* fans out across the many equal-cost routes of an open plane.
  const ca = lineOffset(p, a);
  const cb = lineOffset(p, b);
  if (ca !== cb) return ca < cb;
  const ga = p.g[a]!;
  const gb = p.g[b]!;
  return ga > gb || (ga === gb && a < b);
}

function heapUp(p: Pathfinder, start: number): void {
  const { heap, heapPos } = p;
  let i = start;
  const item = heap[i]!;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    const pn = heap[parent]!;
    if (!less(p, item, pn)) break;
    heap[i] = pn;
    heapPos[pn] = i;
    i = parent;
  }
  heap[i] = item;
  heapPos[item] = i;
}

function heapDown(p: Pathfinder, start: number): void {
  const { heap, heapPos } = p;
  let i = start;
  const item = heap[i]!;
  for (;;) {
    let child = 2 * i + 1;
    if (child >= p.heapSize) break;
    if (child + 1 < p.heapSize && less(p, heap[child + 1]!, heap[child]!)) child++;
    const cn = heap[child]!;
    if (!less(p, cn, item)) break;
    heap[i] = cn;
    heapPos[cn] = i;
    i = child;
  }
  heap[i] = item;
  heapPos[item] = i;
}

function heapPush(p: Pathfinder, cell: number): void {
  p.heap[p.heapSize] = cell;
  p.heapPos[cell] = p.heapSize;
  p.heapSize++;
  heapUp(p, p.heapSize - 1);
}

function heapPop(p: Pathfinder): number {
  const top = p.heap[0]!;
  p.heapSize--;
  if (p.heapSize > 0) {
    p.heap[0] = p.heap[p.heapSize]!;
    p.heapPos[p.heap[0]!] = 0;
    heapDown(p, 0);
  }
  return top;
}

function octile(p: Pathfinder, a: number, b: number): number {
  const n = p.grid.cells;
  const ax = a % n;
  const bx = b % n;
  const dx = ax > bx ? ax - bx : bx - ax;
  const dz =
    (a - ax) / n > (b - bx) / n ? (a - ax) / n - (b - bx) / n : (b - bx) / n - (a - ax) / n;
  return dx > dz ? 10 * dx + 4 * dz : 10 * dz + 4 * dx;
}

/**
 * Cost of walking the straight line between two cells (Bresenham steps, diagonal steps cost 1.4x),
 * or -1 when any cell on it fails `need` or a diagonal step would cut a corner.
 */
function lineCost(p: Pathfinder, a: number, b: number, need: number): number {
  const n = p.grid.cells;
  let x = a % n;
  let z = (a - x) / n;
  const bx = b % n;
  const bz = (b - bx) / n;
  const dx = bx > x ? bx - x : x - bx;
  const dz = bz > z ? bz - z : z - bz;
  const sx = x < bx ? 1 : -1;
  const sz = z < bz ? 1 : -1;
  let err = dx - dz;
  let cost = 0;
  while (x !== bx || z !== bz) {
    const e2 = 2 * err;
    let mx = 0;
    let mz = 0;
    if (e2 > -dz) {
      err -= dz;
      mx = sx;
    }
    if (e2 < dx) {
      err += dx;
      mz = sz;
    }
    const diagonal = mx !== 0 && mz !== 0;
    if (diagonal) {
      if (p.clearance[z * n + x + mx]! < need || p.clearance[(z + mz) * n + x]! < need) return -1;
    }
    x += mx;
    z += mz;
    if (p.clearance[z * n + x]! < need) return -1;
    const base = p.grid.cost[z * n + x]!;
    cost += diagonal ? Math.floor((base * DIAG) / 10) : base;
  }
  return cost;
}

// ---------- coarse sector pass ----------

function sectorOfCell(p: Pathfinder, c: number): number {
  const n = p.grid.cells;
  const x = c % n;
  return Math.floor((c - x) / n / SECTOR) * p.sectors + Math.floor(x / SECTOR);
}

function sectorH(p: Pathfinder, s: number): number {
  const x = s % p.sectors;
  const z = (s - x) / p.sectors;
  return (
    10 *
    ((x > p.sGoalX ? x - p.sGoalX : p.sGoalX - x) + (z > p.sGoalZ ? z - p.sGoalZ : p.sGoalZ - z))
  );
}

/** Cross product of a sector against the start-goal line: how far off the straight route it is. */
function sectorOffLine(p: Pathfinder, s: number): number {
  const x = s % p.sectors;
  const z = (s - x) / p.sectors;
  const v = (x - p.sGoalX) * (p.sStartZ - p.sGoalZ) - (p.sStartX - p.sGoalX) * (z - p.sGoalZ);
  return v < 0 ? -v : v;
}

/** f scaled up with a coarse off-the-line tie-break, so equal-cost routes hug the straight line. */
function sectorKey(p: Pathfinder, f: number, s: number): number {
  const off = sectorOffLine(p, s);
  return f * 1024 + (off > 1023 ? 1023 : off);
}

function sheapPush(p: Pathfinder, key: number, id: number): void {
  const heap = p.sheap;
  const ids = p.sheapId;
  let i = p.sheapSize++;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent]! < key || (heap[parent]! === key && ids[parent]! <= id)) break;
    heap[i] = heap[parent]!;
    ids[i] = ids[parent]!;
    i = parent;
  }
  heap[i] = key;
  ids[i] = id;
}

function sheapPop(p: Pathfinder): number {
  const heap = p.sheap;
  const ids = p.sheapId;
  const top = ids[0]!;
  p.sheapSize--;
  const size = p.sheapSize;
  if (size > 0) {
    const key = heap[size]!;
    const id = ids[size]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (
        c + 1 < size &&
        (heap[c + 1]! < heap[c]! || (heap[c + 1]! === heap[c]! && ids[c + 1]! < ids[c]!))
      )
        c++;
      if (heap[c]! > key || (heap[c]! === key && ids[c]! >= id)) break;
      heap[i] = heap[c]!;
      ids[i] = ids[c]!;
      i = c;
    }
    heap[i] = key;
    ids[i] = id;
  }
  return top;
}

/** Marks the sectors on a coarse route (and their neighbours) as allowed for this search. */
function buildCorridor(p: Pathfinder, startCell: number, goalCell: number): boolean {
  const S = p.sectors;
  const s0 = sectorOfCell(p, startCell);
  const s1 = sectorOfCell(p, goalCell);
  p.sectorStamp++;
  const stamp = p.sectorStamp;
  p.sStartX = s0 % S;
  p.sStartZ = (s0 - p.sStartX) / S;
  p.sGoalX = s1 % S;
  p.sGoalZ = (s1 - p.sGoalX) / S;
  p.sheapSize = 0;
  p.sg[s0] = 0;
  p.sparent[s0] = NONE;
  p.sseen[s0] = stamp;
  sheapPush(p, sectorKey(p, sectorH(p, s0), s0), s0);
  let found = false;
  while (p.sheapSize > 0) {
    const s = sheapPop(p);
    if (p.sclosed[s] === stamp) continue;
    p.sclosed[s] = stamp;
    if (s === s1) {
      found = true;
      break;
    }
    const bits = p.sectorLinks[s]!;
    for (let d = 0; d < 4; d++) {
      if ((bits & (1 << d)) === 0) continue;
      const t = s + (d === 0 ? -S : d === 1 ? 1 : d === 2 ? S : -1);
      if (p.sclosed[t] === stamp) continue;
      const ng = p.sg[s]! + 10;
      if (p.sseen[t] !== stamp || ng < p.sg[t]!) {
        p.sseen[t] = stamp;
        p.sg[t] = ng;
        p.sparent[t] = s;
        sheapPush(p, sectorKey(p, ng + sectorH(p, t), t), t);
      }
    }
  }
  if (!found) return false;
  // Mark the route's sectors (level 2) and the ring around them (level 1). The stamp lives in
  // the high bits so one array serves both levels.
  for (let s = s1; s !== NONE; s = p.sparent[s]!) {
    const sx = s % S;
    const sz = (s - sx) / S;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = sx + dx;
        const z = sz + dz;
        if (x < 0 || z < 0 || x >= S || z >= S) continue;
        const at = z * S + x;
        const level = dx === 0 && dz === 0 ? 2 : 1;
        const cur = p.sectorAllowed[at]! >>> 2 === stamp ? p.sectorAllowed[at]! & 3 : 0;
        if (level > cur) p.sectorAllowed[at] = stamp * 4 + level;
      }
    }
  }
  return true;
}

// ---------- the fine search ----------

function seedSearch(p: Pathfinder, start: number): void {
  p.stamp++;
  p.heapSize = 0;
  p.g[start] = 0;
  p.f[start] = octile(p, start, p.activeGoal);
  p.parent[start] = NONE;
  p.seen[start] = p.stamp;
  heapPush(p, start);
}

function failActive(p: Pathfinder): void {
  const h = p.activeHandle;
  p.status[h] = p.status[h] === PathStatus.Cancelled ? PathStatus.Cancelled : PathStatus.Failed;
  if (p.status[h] === PathStatus.Cancelled) releaseSlot(p, h);
  p.active = false;
  p.completed++;
}

function releaseSlot(p: Pathfinder, h: number): void {
  p.status[h] = PathStatus.Free;
  p.waypointCount[h] = 0;
  p.freeSlots[p.freeCount++] = h;
}

function sectorDistance(p: Pathfinder, a: number, b: number): number {
  const n = p.grid.cells;
  const ax = Math.floor((a % n) / SECTOR);
  const bx = Math.floor((b % n) / SECTOR);
  const az = Math.floor(a / n / SECTOR);
  const bz = Math.floor(b / n / SECTOR);
  return Math.max(ax > bx ? ax - bx : bx - ax, az > bz ? az - bz : bz - az);
}

function beginSearch(p: Pathfinder, h: number): void {
  const need = p.reqNeed[h]!;
  p.activeHandle = h;
  p.activeNeed = need;
  p.active = true;
  p.expanded = 0;
  const startRaw = pathCellOf(p, p.reqStartX[h]!, p.reqStartZ[h]!);
  const goalRaw = pathCellOf(p, p.reqGoalX[h]!, p.reqGoalZ[h]!);
  const start = snapCell(p, startRaw, need, -1);
  if (start === NONE) return failActive(p);
  const label = p.comp[need - 1]![start]!;
  const goal = snapCell(p, goalRaw, need, label);
  if (goal === NONE) return failActive(p);
  p.activeStart = start;
  p.activeGoal = goal;
  p.startCol = start % p.grid.cells;
  p.startRow = (start - p.startCol) / p.grid.cells;
  p.goalCol = goal % p.grid.cells;
  p.goalRow = (goal - p.goalCol) / p.grid.cells;
  // Keep the exact destination when it was already usable.
  const exact = goal === goalRaw;
  p.activeGoalX = exact ? p.reqGoalX[h]! : centreX(p, goal);
  p.activeGoalZ = exact ? p.reqGoalZ[h]! : centreZ(p, goal);
  if (start === goal) {
    p.chain[0] = goal;
    return finishPath(p, 1);
  }
  p.restrictLevel = sectorDistance(p, start, goal) >= 2 && buildCorridor(p, start, goal) ? 2 : 0;
  seedSearch(p, start);
}

function finishPath(p: Pathfinder, length: number): void {
  const h = p.activeHandle;
  const need = p.activeNeed;
  // Greedy string pulling over the cell chain.
  let count = 0;
  let anchor = 0;
  while (anchor < length - 1) {
    let j = anchor + 1;
    // A shortcut must be clear and no more expensive than the grid route it replaces, so paths
    // still go around rough ground instead of cutting through it.
    while (j + 1 < length) {
      const from = p.chain[anchor]!;
      const to = p.chain[j + 1]!;
      const direct = lineCost(p, from, to, need);
      const routed = p.g[to]! - p.g[from]!;
      if (direct < 0 || direct * 100 > routed * 102) break;
      j++;
    }
    p.chain[count++] = p.chain[j]!;
    anchor = j;
  }
  if (length === 1) p.chain[count++] = p.chain[0]!;
  // A path longer than the pool keeps its first MAX_WAYPOINTS waypoints and is marked partial:
  // the follower re-requests from the last one. Thinning would risk cutting through a wall.
  const keep = count > MAX_WAYPOINTS ? MAX_WAYPOINTS : count;
  const base = h * MAX_WAYPOINTS * 2;
  for (let k = 0; k < keep; k++) {
    const cell = p.chain[k]!;
    p.waypoints[base + 2 * k] = centreX(p, cell);
    p.waypoints[base + 2 * k + 1] = centreZ(p, cell);
  }
  p.partial[h] = count > MAX_WAYPOINTS ? 1 : 0;
  if (count <= MAX_WAYPOINTS) {
    p.waypoints[base + 2 * (keep - 1)] = p.activeGoalX;
    p.waypoints[base + 2 * (keep - 1) + 1] = p.activeGoalZ;
  }
  p.waypointCount[h] = keep;
  if (p.status[h] === PathStatus.Cancelled) releaseSlot(p, h);
  else p.status[h] = PathStatus.Ready;
  p.active = false;
  p.completed++;
}

/** Expands up to `budget` nodes of the active search; returns the nodes used. */
function runSearch(p: Pathfinder, budget: number): number {
  const n = p.grid.cells;
  const need = p.activeNeed;
  const goal = p.activeGoal;
  const S = p.sectors;
  let used = 0;
  while (used < budget) {
    if (p.heapSize === 0) {
      if (p.restrictLevel > 0) {
        // The corridor was too tight: widen it, down to the whole map.
        p.restrictLevel--;
        seedSearch(p, p.activeStart);
        continue;
      }
      failActive(p);
      return used;
    }
    const c = heapPop(p);
    p.closed[c] = p.stamp;
    used++;
    if (c === goal) {
      let length = 0;
      for (let k = c; k !== NONE; k = p.parent[k]!) p.chain[length++] = k;
      // chain holds goal..start; reverse in place.
      for (let a = 0, b = length - 1; a < b; a++, b--) {
        const t = p.chain[a]!;
        p.chain[a] = p.chain[b]!;
        p.chain[b] = t;
      }
      finishPath(p, length);
      return used;
    }
    const x = c % n;
    const z = (c - x) / n;
    for (let d = 0; d < 8; d++) {
      const dx = DX[d]!;
      const dz = DZ[d]!;
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const m = nz * n + nx;
      if (p.closed[m] === p.stamp || p.clearance[m]! < need) continue;
      const diagonal = dx !== 0 && dz !== 0;
      if (diagonal && (p.clearance[z * n + nx]! < need || p.clearance[nz * n + x]! < need))
        continue;
      if (p.restrictLevel > 0) {
        const mark = p.sectorAllowed[Math.floor(nz / SECTOR) * S + Math.floor(nx / SECTOR)]!;
        if (mark >>> 2 !== p.sectorStamp || (mark & 3) < p.restrictLevel) continue;
      }
      const base = p.grid.cost[m]!;
      const ng = p.g[c]! + (diagonal ? Math.floor((base * DIAG) / 10) : base);
      if (p.seen[m] !== p.stamp) {
        p.seen[m] = p.stamp;
        p.g[m] = ng;
        p.f[m] = ng + octile(p, m, goal);
        p.parent[m] = c;
        heapPush(p, m);
      } else if (ng < p.g[m]!) {
        p.g[m] = ng;
        p.f[m] = ng + octile(p, m, goal);
        p.parent[m] = c;
        heapUp(p, p.heapPos[m]!);
      }
    }
  }
  return used;
}

// ---------- public API ----------

/**
 * Queues a path request (Q8 world positions, `need` 1..MAX_NEED). Returns a handle, or -1 when
 * the pool or queue is full. Poll `pathStatus`; call `releasePath` when done with the result.
 */
export function requestPath(
  p: Pathfinder,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  need: number,
): number {
  if (p.freeCount === 0 || p.qTail - p.qHead >= QUEUE_CAPACITY) return NONE;
  const h = p.freeSlots[--p.freeCount]!;
  p.status[h] = PathStatus.Pending;
  p.reqStartX[h] = startX;
  p.reqStartZ[h] = startZ;
  p.reqGoalX[h] = goalX;
  p.reqGoalZ[h] = goalZ;
  p.reqNeed[h] = need < 1 ? 1 : need > MAX_NEED ? MAX_NEED : need;
  p.waypointCount[h] = 0;
  p.partial[h] = 0;
  p.cursor[h] = 0;
  p.qHandle[p.qTail % QUEUE_CAPACITY] = h;
  p.qTail++;
  return h;
}

export function pathStatus(p: Pathfinder, handle: number): PathStatus {
  return p.status[handle] as PathStatus;
}

/** True when the path stops short of the goal (re-request from its last waypoint). */
export function pathPartial(p: Pathfinder, handle: number): boolean {
  return p.partial[handle] === 1;
}

export function pathLength(p: Pathfinder, handle: number): number {
  return p.waypointCount[handle]!;
}

export function pathX(p: Pathfinder, handle: number, k: number): number {
  return p.waypoints[(handle * MAX_WAYPOINTS + k) * 2]!;
}

export function pathZ(p: Pathfinder, handle: number, k: number): number {
  return p.waypoints[(handle * MAX_WAYPOINTS + k) * 2 + 1]!;
}

/** Gives a handle back. A request still waiting or running is cancelled and freed when reached. */
export function releasePath(p: Pathfinder, handle: number): void {
  const s = p.status[handle];
  if (s === PathStatus.Pending) p.status[handle] = PathStatus.Cancelled;
  else if (s === PathStatus.Ready || s === PathStatus.Failed) releaseSlot(p, handle);
}

/** One tick of pathfinding: spends up to `nodeBudget` node expansions across queued requests. */
export function stepPathfinder(p: Pathfinder): number {
  let budget = p.nodeBudget;
  let spent = 0;
  while (budget > 0) {
    if (!p.active) {
      if (p.qHead === p.qTail) break;
      const h = p.qHandle[p.qHead % QUEUE_CAPACITY]!;
      p.qHead++;
      if (p.status[h] === PathStatus.Cancelled) {
        releaseSlot(p, h);
        continue;
      }
      beginSearch(p, h);
      if (!p.active) continue;
    }
    const used = runSearch(p, budget);
    budget -= used;
    spent += used;
    if (used === 0 && p.active) break;
  }
  p.expanded += spent;
  p.totalExpanded += spent;
  return spent;
}
