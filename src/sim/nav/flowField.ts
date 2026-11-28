import { COST_BLOCKED, type NavGrid } from './grid';
import { type Pathfinder } from './pathfinder';

/**
 * Flow fields (docs/03 4.4): one field per destination, shared by every squad heading there.
 * Fields are built outward from the goal by Dijkstra, a node budget per tick, and stop once
 * every requesting squad is covered (plus a margin), so a short trip does not pay for the whole
 * map. They live in a small cache with reference counts: a field nobody holds stays cached and
 * is evicted oldest first. Nothing allocates after creation.
 */

export const FIELD_SLOTS = 8;
/** Node expansions per `stepFlowFields` call. */
export const FIELD_BUDGET = 3000;
/** Requesting cells remembered per build: building stops when all are settled. */
const MAX_REQUIRED = 64;
/** Extra reach beyond the farthest requester, as cost units (20 open cells). */
const MARGIN = 200;
/** `dirAt` value on the goal cell. */
export const FIELD_GOAL = 8;
/** `dirAt` value for a cell the build did not reach. */
export const FIELD_NONE = 255;

export const FieldState = { Free: 0, Building: 1, Ready: 2, Failed: 3 } as const;
export type FieldState = (typeof FieldState)[keyof typeof FieldState];

/** Neighbour offsets, shared with the pathfinder's order: N, E, S, W, NE, SE, SW, NW. */
export const DIR_X = [0, 1, 0, -1, 1, 1, -1, -1];
export const DIR_Z = [-1, 0, 1, 0, -1, 1, 1, -1];

function opposite(d: number): number {
  return d < 4 ? (d + 2) & 3 : 4 + ((d - 2) & 3);
}

export interface FlowFields {
  readonly grid: NavGrid;
  readonly pf: Pathfinder;
  /** `FIELD_SLOTS * cells` direction codes: 0..7 toward the goal, FIELD_GOAL, FIELD_NONE. */
  readonly dir: Uint8Array;
  readonly goalCell: Int32Array;
  readonly need: Uint8Array;
  readonly refs: Uint16Array;
  readonly state: Uint8Array;
  readonly lastUsed: Int32Array;
  /** The cell of the squad that first asked for each slot (its build must reach it). */
  readonly firstCell: Int32Array;
  /** Cost to the goal of the farthest cell reached, for tests and the debug view. */
  readonly reach: Int32Array;

  // Build queue and active build.
  readonly queue: Uint8Array;
  qHead: number;
  qLen: number;
  building: number;
  readonly dist: Int32Array;
  readonly seen: Uint32Array;
  readonly closed: Uint32Array;
  readonly heap: Int32Array;
  readonly heapPos: Int32Array;
  heapSize: number;
  stamp: number;
  readonly required: Int32Array;
  /** Per cell: equals `stamp` when the cell is one of the active build's required cells. */
  readonly reqMark: Uint32Array;
  requiredCount: number;
  /** Required cells not yet settled. */
  requiredLeft: number;
  /** Stop popping once the cost passes this (set when every requester is settled). */
  limit: number;
  clock: number;
  /** Lifetime expansions, for tests. */
  totalExpanded: number;
}

export function createFlowFields(pf: Pathfinder): FlowFields {
  const grid = pf.grid;
  const cells = grid.cells * grid.cells;
  return {
    grid,
    pf,
    dir: new Uint8Array(FIELD_SLOTS * cells).fill(FIELD_NONE),
    goalCell: new Int32Array(FIELD_SLOTS).fill(-1),
    need: new Uint8Array(FIELD_SLOTS),
    refs: new Uint16Array(FIELD_SLOTS),
    state: new Uint8Array(FIELD_SLOTS),
    lastUsed: new Int32Array(FIELD_SLOTS),
    firstCell: new Int32Array(FIELD_SLOTS),
    reach: new Int32Array(FIELD_SLOTS),
    queue: new Uint8Array(FIELD_SLOTS),
    qHead: 0,
    qLen: 0,
    building: -1,
    dist: new Int32Array(cells),
    seen: new Uint32Array(cells),
    closed: new Uint32Array(cells),
    heap: new Int32Array(cells),
    heapPos: new Int32Array(cells),
    heapSize: 0,
    stamp: 0,
    required: new Int32Array(MAX_REQUIRED),
    reqMark: new Uint32Array(cells),
    requiredCount: 0,
    requiredLeft: 0,
    limit: 0x7fffffff,
    clock: 0,
    totalExpanded: 0,
  };
}

// ---- heap on (dist, cell) ----

function less(f: FlowFields, a: number, b: number): boolean {
  const da = f.dist[a]!;
  const db = f.dist[b]!;
  return da < db || (da === db && a < b);
}

function up(f: FlowFields, start: number): void {
  let i = start;
  const item = f.heap[i]!;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    const pn = f.heap[parent]!;
    if (!less(f, item, pn)) break;
    f.heap[i] = pn;
    f.heapPos[pn] = i;
    i = parent;
  }
  f.heap[i] = item;
  f.heapPos[item] = i;
}

function down(f: FlowFields, start: number): void {
  let i = start;
  const item = f.heap[i]!;
  for (;;) {
    let c = 2 * i + 1;
    if (c >= f.heapSize) break;
    if (c + 1 < f.heapSize && less(f, f.heap[c + 1]!, f.heap[c]!)) c++;
    const cn = f.heap[c]!;
    if (!less(f, cn, item)) break;
    f.heap[i] = cn;
    f.heapPos[cn] = i;
    i = c;
  }
  f.heap[i] = item;
  f.heapPos[item] = i;
}

function push(f: FlowFields, cell: number): void {
  f.heap[f.heapSize] = cell;
  f.heapPos[cell] = f.heapSize;
  f.heapSize++;
  up(f, f.heapSize - 1);
}

function pop(f: FlowFields): number {
  const top = f.heap[0]!;
  f.heapSize--;
  if (f.heapSize > 0) {
    f.heap[0] = f.heap[f.heapSize]!;
    f.heapPos[f.heap[0]!] = 0;
    down(f, 0);
  }
  return top;
}

// ---- cache ----

/**
 * Asks for a field to `goalCell` for squads of width class `need`; `requesterCell` is where the
 * asking squad stands, so the build knows how far it has to reach. Returns a slot to poll with
 * `fieldState` and give back with `releaseField`, or -1 when every slot is in use.
 */
export function acquireField(
  f: FlowFields,
  goalCell: number,
  need: number,
  requesterCell: number,
): number {
  let free = -1;
  let evict = -1;
  for (let s = 0; s < FIELD_SLOTS; s++) {
    if (f.state[s] !== FieldState.Free && f.goalCell[s] === goalCell && f.need[s] === need) {
      f.refs[s]!++;
      f.lastUsed[s] = f.clock;
      if (s === f.building) addRequired(f, requesterCell);
      return s;
    }
    if (f.state[s] === FieldState.Free) {
      if (free < 0) free = s;
    } else if (f.refs[s] === 0 && f.state[s] !== FieldState.Building) {
      if (evict < 0 || f.lastUsed[s]! < f.lastUsed[evict]!) evict = s;
    }
  }
  const slot = free >= 0 ? free : evict;
  if (slot < 0) return -1;
  f.goalCell[slot] = goalCell;
  f.need[slot] = need;
  f.refs[slot] = 1;
  f.state[slot] = FieldState.Building;
  f.lastUsed[slot] = f.clock;
  f.reach[slot] = 0;
  f.firstCell[slot] = requesterCell;
  f.queue[(f.qHead + f.qLen) % FIELD_SLOTS] = slot;
  f.qLen++;
  if (f.building < 0 && f.qLen === 1) startBuild(f);
  return slot;
}

/** Remembers a requester so the active build reaches it. */
function addRequired(f: FlowFields, cell: number): void {
  if (f.building < 0 || f.requiredCount >= MAX_REQUIRED) return;
  if (f.reqMark[cell] === f.stamp) return;
  f.reqMark[cell] = f.stamp;
  f.required[f.requiredCount++] = cell;
  if (f.closed[cell] !== f.stamp) {
    f.requiredLeft++;
    f.limit = 0x7fffffff;
  } else if (f.requiredLeft <= 0) {
    // Already settled: the build may stop a margin past what it has reached.
    const reach = f.reach[f.building]!;
    f.limit = reach + (reach >> 2) + MARGIN;
  }
}

export function releaseField(f: FlowFields, slot: number): void {
  if (slot < 0 || slot >= FIELD_SLOTS || f.refs[slot] === 0) return;
  f.refs[slot]!--;
  // A failed field nobody wants is freed at once; a good one stays cached.
  if (f.refs[slot] === 0 && f.state[slot] === FieldState.Failed) f.state[slot] = FieldState.Free;
}

export function fieldState(f: FlowFields, slot: number): FieldState {
  return f.state[slot] as FieldState;
}

/** Direction code at `cell` (0..7, FIELD_GOAL, or FIELD_NONE when not covered). */
export function fieldDir(f: FlowFields, slot: number, cell: number): number {
  return f.dir[slot * f.grid.cells * f.grid.cells + cell]!;
}

// ---- building ----

function startBuild(f: FlowFields): void {
  // Skip queue entries that were freed or failed while waiting.
  while (f.qLen > 0) {
    const slot = f.queue[f.qHead]!;
    if (f.state[slot] === FieldState.Building) break;
    f.qHead = (f.qHead + 1) % FIELD_SLOTS;
    f.qLen--;
  }
  if (f.qLen === 0) {
    f.building = -1;
    return;
  }
  const slot = f.queue[f.qHead]!;
  const cells = f.grid.cells * f.grid.cells;
  f.building = slot;
  f.dir.fill(FIELD_NONE, slot * cells, (slot + 1) * cells);
  f.stamp++;
  f.heapSize = 0;
  f.requiredCount = 0;
  f.requiredLeft = 0;
  f.limit = 0x7fffffff;
  const goal = f.goalCell[slot]!;
  const need = f.need[slot]!;
  if (f.pf.clearance[goal]! < need) {
    f.state[slot] = FieldState.Failed;
    finishBuild(f);
    return;
  }
  f.dist[goal] = 0;
  f.seen[goal] = f.stamp;
  f.dir[slot * cells + goal] = FIELD_GOAL;
  push(f, goal);
  addRequired(f, f.firstCell[slot]!);
}

function finishBuild(f: FlowFields): void {
  f.qHead = (f.qHead + 1) % FIELD_SLOTS;
  f.qLen--;
  f.building = -1;
  startBuild(f);
}

function isRequired(f: FlowFields, cell: number): boolean {
  return f.reqMark[cell] === f.stamp;
}

/** One tick of field building: up to FIELD_BUDGET node expansions. */
export function stepFlowFields(f: FlowFields, tick: number): number {
  f.clock = tick;
  if (f.building < 0) startBuild(f);
  let used = 0;
  const n = f.grid.cells;
  const cells = n * n;
  while (f.building >= 0 && used < FIELD_BUDGET) {
    const slot = f.building;
    const need = f.need[slot]!;
    const base = slot * cells;
    if (f.heapSize === 0) {
      f.state[slot] = FieldState.Ready;
      finishBuild(f);
      continue;
    }
    const c = pop(f);
    f.closed[c] = f.stamp;
    used++;
    const dc = f.dist[c]!;
    if (dc > f.reach[slot]!) f.reach[slot] = dc;
    if (isRequired(f, c)) {
      f.requiredLeft--;
      if (f.requiredLeft <= 0 && f.requiredCount > 0) f.limit = dc + (dc >> 2) + MARGIN;
    }
    if (dc > f.limit) {
      f.state[slot] = FieldState.Ready;
      finishBuild(f);
      continue;
    }
    const x = c % n;
    const z = (c - x) / n;
    for (let d = 0; d < 8; d++) {
      const nx = x + DIR_X[d]!;
      const nz = z + DIR_Z[d]!;
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const m = nz * n + nx;
      if (f.closed[m] === f.stamp || f.pf.clearance[m]! < need) continue;
      const diagonal = DIR_X[d] !== 0 && DIR_Z[d] !== 0;
      if (diagonal && (f.pf.clearance[z * n + nx]! < need || f.pf.clearance[nz * n + x]! < need))
        continue;
      const cost = f.grid.cost[c]!;
      if (cost === COST_BLOCKED) continue;
      const nd = dc + (diagonal ? Math.floor((cost * 14) / 10) : cost);
      if (f.seen[m] !== f.stamp) {
        f.seen[m] = f.stamp;
        f.dist[m] = nd;
        f.dir[base + m] = opposite(d);
        push(f, m);
      } else if (nd < f.dist[m]!) {
        f.dist[m] = nd;
        f.dir[base + m] = opposite(d);
        up(f, f.heapPos[m]!);
      }
    }
  }
  f.totalExpanded += used;
  return used;
}
