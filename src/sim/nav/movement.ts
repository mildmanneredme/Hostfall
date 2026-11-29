import { CommandType, FRONTAGE_UNIT_Q8, Stance } from '../commands';
import { angleDiff, clamp, cos, headingOf, hypot, idiv, sin } from '../core/fixed';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { MAX_SQUADS, NONE, ORDER_RING, type World } from '../core/world';
import { slotOffset, roomForWidth } from './formation';
import {
  acquireField,
  createFlowFields,
  DIR_X,
  DIR_Z,
  FIELD_GOAL,
  FIELD_NONE,
  fieldDir,
  fieldState,
  FieldState,
  releaseField,
  stepFlowFields,
  type FlowFields,
} from './flowField';
import { COST_BLOCKED, type NavGrid } from './grid';
import {
  createPathfinder,
  PathStatus,
  pathCellOf,
  pathLength,
  pathX,
  pathZ,
  releasePath,
  requestPath,
  stepPathfinder,
  type Pathfinder,
} from './pathfinder';
import {
  createSpatialHash,
  queryRadius,
  rebuildSpatialHash,
  type SpatialHash,
} from './spatialHash';

/**
 * Squad movement (M3-T4). Three systems:
 *  - `pathing` (Pathing phase): gives each squad with a Move order a path request, drops
 *    paths for squads that no longer have one, and spends the pathfinder's per-tick budget.
 *  - `squad-move` (Movement phase): walks each squad's centre along its path.
 *  - `soldier-steer` (Movement phase, after): soldiers steer to their formation slots at a
 *    capped speed with separation from neighbours, and never step onto impassable cells.
 * Soldiers never pathfind. Everything is integer arithmetic and allocation free.
 */

/** Squad speed in Q8 metres per tick (4 m/s at 10 Hz). */
export const SQUAD_SPEED = 102;
/** Soldiers catch up to their slots a little faster than the squad walks (5.2 m/s). */
export const SOLDIER_SPEED = 133;
/** Squad turn rate per tick, brads (about 16 degrees). */
export const SQUAD_TURN = 3000;
/** Width class squads path with: keeps the centre 2 cells from walls. */
export const SQUAD_NEED = 2;
/** Neighbours closer than this (0.6 m, Q8) push each other apart. */
const SEPARATION_RADIUS = 154;
/** A soldier this far from its slot (20 m, Q8) is placed there at once (spawns, respawns). */
const SNAP_DISTANCE = 5120;
const MAX_PUSH = 40;
const NEIGHBOURS = 6;
/** Squads sharing a destination at which a flow field replaces per-squad A*. */
export const FLOW_MIN_SQUADS = 6;
/** Shorter trips than this (60 m, Q8) never use a field. */
const FIELD_MIN_TRIP = 15360;
/** A squad on a field switches to its own path for the last stretch (40 m, Q8). */
const HANDOFF = 10240;
/** Cells of look-ahead when following a field, so squads do not zig-zag between 8 directions. */
const LOOKAHEAD = 4;
/** Group offsets are capped at this distance from the group target (120 m, Q8). */
const GROUP_RADIUS = 30720;
/** Squads of one group keep at least this far apart at their goals (28 m, Q8). */
const GOAL_SPACING = 7168;
const SPREAD_PASSES = 12;
const MODE_NONE = 0;
const MODE_PATH = 1;
const MODE_FIELD = 2;
const ANIM_IDLE = 0;
const ANIM_WALK = 1;

export interface Movement {
  readonly grid: NavGrid;
  readonly pathfinder: Pathfinder;
  readonly flow: FlowFields;
  /** Per squad: the order target the state below was built for, the personal goal inside the
   * group's spread, the group size, whether goal state is current, and how it is travelling. */
  readonly keyX: Int32Array;
  readonly keyZ: Int32Array;
  readonly goalX: Int32Array;
  readonly goalZ: Int32Array;
  readonly groupSize: Uint16Array;
  readonly assigned: Uint8Array;
  readonly mode: Uint8Array;
  readonly fieldSlot: Uint8Array;
  /** Scratch: the squads of the group being assigned. */
  readonly groupFirst: Int32Array;
  readonly bucketStart: Int32Array;
  readonly bucketCursor: Int32Array;
  readonly bucketItems: Int32Array;
  readonly bucketOf: Int32Array;
  /** Per squad: the squad stands still while the tick is below this (set by combat on contact). */
  readonly haltUntil: Int32Array;
  /** The front order (kind, or 255 for none, and its point) when the halt was set: a different
   * front order means the player or the squad's own pursuit has moved on, so the halt is void. */
  readonly haltKind: Uint8Array;
  readonly haltX: Int32Array;
  readonly haltZ: Int32Array;
  readonly mapQ8: number;
  readonly hash: SpatialHash;
  readonly slot: Int32Array;
  readonly near: Int32Array;
  /** Squads that walked this tick, for tests. */
  moved: number;
}

export function createMovement(grid: NavGrid, capacity: number): Movement {
  const mapQ8 = grid.cells * grid.cellM * 256;
  const pathfinder = createPathfinder(grid);
  const goalCols = Math.floor(mapQ8 / GOAL_SPACING) + 1;
  const goalBuckets = goalCols * goalCols;
  return {
    grid,
    pathfinder,
    flow: createFlowFields(pathfinder),
    keyX: new Int32Array(MAX_SQUADS),
    keyZ: new Int32Array(MAX_SQUADS),
    goalX: new Int32Array(MAX_SQUADS),
    goalZ: new Int32Array(MAX_SQUADS),
    groupSize: new Uint16Array(MAX_SQUADS),
    assigned: new Uint8Array(MAX_SQUADS),
    mode: new Uint8Array(MAX_SQUADS),
    fieldSlot: new Uint8Array(MAX_SQUADS).fill(255),
    groupFirst: new Int32Array(MAX_SQUADS),
    bucketStart: new Int32Array(goalBuckets + 1),
    bucketCursor: new Int32Array(goalBuckets),
    bucketItems: new Int32Array(MAX_SQUADS),
    bucketOf: new Int32Array(MAX_SQUADS),
    haltUntil: new Int32Array(MAX_SQUADS),
    haltKind: new Uint8Array(MAX_SQUADS),
    haltX: new Int32Array(MAX_SQUADS),
    haltZ: new Int32Array(MAX_SQUADS),
    mapQ8,
    hash: createSpatialHash(mapQ8, mapQ8, capacity),
    slot: new Int32Array(2),
    near: new Int32Array(NEIGHBOURS),
    moved: 0,
  };
}

/** Registers the three systems on `sim`. */
export function registerMovement(sim: Sim, mv: Movement): void {
  registerSystem(sim, 'path-sweep', Phase.Ai, (w) => sweepSystem(w, mv));
  registerSystem(sim, 'pathing', Phase.Pathing, (w) => pathingSystem(w, mv));
  registerSystem(sim, 'squad-move', Phase.Movement, (w) => squadMoveSystem(w, mv));
  registerSystem(sim, 'soldier-steer', Phase.Movement, (w) => steerSystem(w, mv));
}

function frontMove(w: World, id: number): number {
  const q = w.squads;
  if ((q.orderLen[id] as number) === 0) return -1;
  const at = id * ORDER_RING + (q.orderHead[id] as number);
  const kind = q.orderKind[at];
  return kind === CommandType.Move ||
    kind === CommandType.AttackMove ||
    kind === CommandType.Retreat ||
    kind === CommandType.Face
    ? at
    : -1;
}

function popOrder(w: World, id: number): void {
  const q = w.squads;
  q.orderHead[id] = ((q.orderHead[id] as number) + 1) % ORDER_RING;
  q.orderLen[id] = (q.orderLen[id] as number) - 1;
}

function dropPath(w: World, mv: Movement, id: number): void {
  const h = w.squads.pathHandle[id] as number;
  if (h !== NONE) releasePath(mv.pathfinder, h);
  w.squads.pathHandle[id] = NONE;
}

function dropField(mv: Movement, id: number): void {
  const slot = mv.fieldSlot[id] as number;
  if (slot !== 255) releaseField(mv.flow, slot);
  mv.fieldSlot[id] = 255;
}

/** Forgets everything the squad was doing to get somewhere. */
function resetTravel(w: World, mv: Movement, id: number): void {
  dropPath(w, mv, id);
  dropField(mv, id);
  mv.assigned[id] = 0;
  mv.mode[id] = MODE_NONE;
}

/**
 * First system of the tick: a squad destroyed last tick may still hold a path or a field, and
 * its id can be reused before the pathing system sees it, so release everything here.
 */
function sweepSystem(w: World, mv: Movement): void {
  const q = w.squads;
  for (let id = 0; id < MAX_SQUADS; id++) {
    if (
      q.alive[id] === 0 &&
      (q.pathHandle[id] !== NONE || mv.fieldSlot[id] !== 255 || mv.assigned[id] === 1)
    ) {
      resetTravel(w, mv, id);
    }
  }
}

/**
 * Gives every squad whose front Move order has no current goal state a personal goal. Squads
 * whose new order names the same target form a group: each keeps its offset from the group's
 * centre (capped), then goals closer than GOAL_SPACING are pushed apart, so a group order
 * spreads out at the destination instead of stacking.
 */
function assignGoals(w: World, mv: Movement): void {
  const q = w.squads;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const at = frontMove(w, id);
    if (at < 0) {
      if (mv.assigned[id] === 1) resetTravel(w, mv, id);
      continue;
    }
    const tx = q.orderX[at] as number;
    const tz = q.orderZ[at] as number;
    if (mv.assigned[id] === 1 && mv.keyX[id] === tx && mv.keyZ[id] === tz) continue;
    resetTravel(w, mv, id); // new or changed order
    // Gather this squad's group: every squad with the same pending target and no goal yet.
    let count = 0;
    let sx = 0;
    let sz = 0;
    for (let m = 0; m < w.squadOrderLen; m++) {
      const j = w.squadOrder[m] as number;
      const aj = frontMove(w, j);
      if (aj < 0 || q.orderX[aj] !== tx || q.orderZ[aj] !== tz) continue;
      if (mv.assigned[j] === 1 && mv.keyX[j] === tx && mv.keyZ[j] === tz) continue;
      count++;
      sx += q.centreX[j] as number;
      sz += q.centreZ[j] as number;
    }
    const mx = Math.floor(sx / count);
    const mz = Math.floor(sz / count);
    const first = mv.groupFirst;
    let k = 0;
    for (let m = 0; m < w.squadOrderLen; m++) {
      const j = w.squadOrder[m] as number;
      const aj = frontMove(w, j);
      if (aj < 0 || q.orderX[aj] !== tx || q.orderZ[aj] !== tz) continue;
      if (mv.assigned[j] === 1 && mv.keyX[j] === tx && mv.keyZ[j] === tz) continue;
      resetTravel(w, mv, j); // release the path and field of its previous order
      let ox = (q.centreX[j] as number) - mx;
      let oz = (q.centreZ[j] as number) - mz;
      const d = hypot(ox, oz);
      if (d > GROUP_RADIUS) {
        ox = idiv(ox * GROUP_RADIUS, d);
        oz = idiv(oz * GROUP_RADIUS, d);
      }
      if (count === 1) ox = oz = 0;
      mv.goalX[j] = tx + ox;
      mv.goalZ[j] = tz + oz;
      mv.keyX[j] = tx;
      mv.keyZ[j] = tz;
      mv.groupSize[j] = count;
      mv.assigned[j] = 1;
      mv.mode[j] = MODE_NONE;
      if (k < first.length) first[k++] = j;
    }
    spreadGoals(mv, k, mv.mapQ8);
  }
}

/**
 * Pushes the goals of the first `n` squads in `groupFirst` apart until none is closer than
 * GOAL_SPACING. Goals are bucketed into a grid of GOAL_SPACING cells each pass, so a pass looks
 * only at the nine buckets around a goal (O(n) per pass, not O(n^2)); goals are kept inside the
 * map so the grid always covers them.
 */
function spreadGoals(mv: Movement, n: number, mapQ8: number): void {
  const ids = mv.groupFirst;
  const cols = Math.floor(mapQ8 / GOAL_SPACING) + 1;
  const buckets = cols * cols;
  const start = mv.bucketStart;
  const items = mv.bucketItems;
  const of = mv.bucketOf;
  const lo = GOAL_SPACING >> 1;
  const hi = mapQ8 - lo;
  for (let pass = 0; pass < SPREAD_PASSES; pass++) {
    start.fill(0, 0, buckets + 1);
    for (let a = 0; a < n; a++) {
      const i = ids[a] as number;
      const gx = clamp(mv.goalX[i] as number, lo, hi);
      const gz = clamp(mv.goalZ[i] as number, lo, hi);
      mv.goalX[i] = gx;
      mv.goalZ[i] = gz;
      const bkt = Math.floor(gz / GOAL_SPACING) * cols + Math.floor(gx / GOAL_SPACING);
      of[a] = bkt;
      start[bkt + 1]!++;
    }
    for (let k = 0; k < buckets; k++)
      start[k + 1] = (start[k + 1] as number) + (start[k] as number);
    // `items` is filled with positions in `ids`, in ascending order within a bucket.
    const cursor = mv.bucketCursor;
    for (let k = 0; k < buckets; k++) cursor[k] = start[k] as number;
    for (let a = 0; a < n; a++) items[(cursor[of[a] as number] as number)++] = a;
    let moved = false;
    for (let a = 0; a < n; a++) {
      const i = ids[a] as number;
      const bx = (of[a] as number) % cols;
      const bz = ((of[a] as number) - bx) / cols;
      for (let nz = bz - 1; nz <= bz + 1; nz++) {
        if (nz < 0 || nz >= cols) continue;
        for (let nx = bx - 1; nx <= bx + 1; nx++) {
          if (nx < 0 || nx >= cols) continue;
          const cell = nz * cols + nx;
          for (let k = start[cell] as number; k < (start[cell + 1] as number); k++) {
            const b = items[k] as number;
            if (b <= a) continue; // each pair once
            const j = ids[b] as number;
            let dx = (mv.goalX[j] as number) - (mv.goalX[i] as number);
            let dz = (mv.goalZ[j] as number) - (mv.goalZ[i] as number);
            if (dx * dx + dz * dz >= GOAL_SPACING * GOAL_SPACING) continue;
            const d = hypot(dx, dz);
            if (d >= GOAL_SPACING) continue;
            if (d === 0) {
              // Same point: separate along a direction derived from the pair, deterministically.
              dx = 1;
              dz = (a + b) & 1 ? 1 : -1;
            }
            const dd = d === 0 ? hypot(dx, dz) : d;
            const push = (GOAL_SPACING - d) >> 1;
            const px = idiv(dx * push, dd);
            const pz = idiv(dz * push, dd);
            mv.goalX[i] = (mv.goalX[i] as number) - px;
            mv.goalZ[i] = (mv.goalZ[i] as number) - pz;
            mv.goalX[j] = (mv.goalX[j] as number) + px;
            mv.goalZ[j] = (mv.goalZ[j] as number) + pz;
            moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }
}

function pathingSystem(w: World, mv: Movement): void {
  const q = w.squads;
  const pf = mv.pathfinder;
  assignGoals(w, mv);
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    if (mv.assigned[id] === 0) continue;
    const gx = mv.goalX[id] as number;
    const gz = mv.goalZ[id] as number;
    if (mv.mode[id] === MODE_NONE) {
      const cx = q.centreX[id] as number;
      const cz = q.centreZ[id] as number;
      const trip = hypot(gx - cx, gz - cz);
      mv.mode[id] = MODE_PATH;
      if ((mv.groupSize[id] as number) >= FLOW_MIN_SQUADS && trip > FIELD_MIN_TRIP) {
        const slot = acquireField(
          mv.flow,
          pathCellOf(pf, mv.keyX[id] as number, mv.keyZ[id] as number),
          SQUAD_NEED,
          pathCellOf(pf, cx, cz),
        );
        if (slot >= 0) {
          mv.fieldSlot[id] = slot;
          mv.mode[id] = MODE_FIELD;
        }
      }
    }
    if (mv.mode[id] === MODE_FIELD) {
      const slot = mv.fieldSlot[id] as number;
      if (fieldState(mv.flow, slot) === FieldState.Failed) {
        dropField(mv, id);
        mv.mode[id] = MODE_PATH;
      }
    }
    if (mv.mode[id] === MODE_PATH) {
      let h = q.pathHandle[id] as number;
      if (h !== NONE && (pf.reqGoalX[h] !== gx || pf.reqGoalZ[h] !== gz)) {
        dropPath(w, mv, id);
        h = NONE;
      }
      if (h === NONE) {
        const got = requestPath(
          pf,
          q.centreX[id] as number,
          q.centreZ[id] as number,
          gx,
          gz,
          SQUAD_NEED,
        );
        if (got >= 0) q.pathHandle[id] = got;
      }
    }
  }
  stepPathfinder(pf);
  stepFlowFields(mv.flow, w.tick);
}

/** Turns the squad toward `heading` by at most SQUAD_TURN. */
function turnToward(w: World, id: number, heading: number): void {
  const q = w.squads;
  const turn = angleDiff(q.facing[id] as number, heading);
  const step = turn > SQUAD_TURN ? SQUAD_TURN : turn < -SQUAD_TURN ? -SQUAD_TURN : turn;
  q.facing[id] = ((q.facing[id] as number) + step) & 0xffff;
}

/** Walks the centre up to SQUAD_SPEED toward (wx, wz); returns true on arrival. */
function stepToward(w: World, id: number, wx: number, wz: number): boolean {
  const q = w.squads;
  const cx = q.centreX[id] as number;
  const cz = q.centreZ[id] as number;
  const dx = wx - cx;
  const dz = wz - cz;
  const dist = hypot(dx, dz);
  if (dist > 0) turnToward(w, id, headingOf(dx, dz));
  if (dist <= SQUAD_SPEED) {
    q.centreX[id] = wx;
    q.centreZ[id] = wz;
    return true;
  }
  q.centreX[id] = cx + idiv(dx * SQUAD_SPEED, dist);
  q.centreZ[id] = cz + idiv(dz * SQUAD_SPEED, dist);
  return false;
}

function arrived(w: World, mv: Movement, id: number): void {
  resetTravel(w, mv, id);
  const at = frontMove(w, id);
  if (at < 0) return;
  // A final facing (anything but 0xffff) is taken on arrival; soldiers then steer to the new line.
  const facing = w.squads.orderArg[at] as number;
  if (facing !== 0xffff) w.squads.facing[id] = facing;
  popOrder(w, id);
}

/** `haltKind` value for a hold that does not depend on the front order or the stance (Brace). */
export const HALT_LOCKED = 254;

/** True while the squad's halt still matches the order it was set under (and it is not kiting). */
function haltHolds(w: World, mv: Movement, id: number): boolean {
  const q = w.squads;
  if (mv.haltKind[id] === HALT_LOCKED) return true;
  if (q.stance[id] === Stance.Skirmish) return false;
  if ((q.orderLen[id] as number) === 0) return mv.haltKind[id] === 255;
  const at = id * ORDER_RING + (q.orderHead[id] as number);
  return (
    q.orderKind[at] === mv.haltKind[id] &&
    q.orderX[at] === mv.haltX[id] &&
    q.orderZ[at] === mv.haltZ[id]
  );
}

function squadMoveSystem(w: World, mv: Movement): void {
  const q = w.squads;
  const pf = mv.pathfinder;
  mv.moved = 0;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    if (mv.assigned[id] === 0) continue;
    if (w.tick < (mv.haltUntil[id] as number) && haltHolds(w, mv, id)) continue; // fighting
    if (mv.mode[id] === MODE_FIELD) {
      followField(w, mv, id);
      continue;
    }
    const h = q.pathHandle[id] as number;
    if (h === NONE) continue;
    const status = pf.status[h];
    if (status === PathStatus.Failed) {
      arrived(w, mv, id); // nowhere to go for this width class: drop the order
      continue;
    }
    if (status !== PathStatus.Ready) continue; // still queued or searching: stand and wait
    const k = pf.cursor[h] as number;
    if (stepToward(w, id, pathX(pf, h, k), pathZ(pf, h, k))) {
      pf.cursor[h] = k + 1;
      if (k + 1 >= pathLength(pf, h)) finishLeg(w, mv, id, h);
    }
    mv.moved++;
  }
}

/** Follows the shared flow field; hands over to a personal path for the last stretch. */
function followField(w: World, mv: Movement, id: number): void {
  const q = w.squads;
  const pf = mv.pathfinder;
  const slot = mv.fieldSlot[id] as number;
  if (fieldState(mv.flow, slot) !== FieldState.Ready) return; // still building: stand and wait
  const cx = q.centreX[id] as number;
  const cz = q.centreZ[id] as number;
  const n = mv.grid.cells;
  const q8 = mv.grid.cellM * 256;
  const cell = pathCellOf(pf, cx, cz);
  let d = fieldDir(mv.flow, slot, cell);
  const near = hypot((mv.goalX[id] as number) - cx, (mv.goalZ[id] as number) - cz) <= HANDOFF;
  if (near || d === FIELD_GOAL || d === FIELD_NONE) {
    dropField(mv, id);
    mv.mode[id] = MODE_PATH; // pathing requests the last stretch next tick
    return;
  }
  // Aim a few cells down the field so the walk is smooth, but only as far as the straight line
  // from the squad stays on ground wide enough for it (a field turning round a corner would
  // otherwise cut the corner). If even the first step is unsafe the squad aims at the centre of its own cell.
  let tx = cell % n;
  let tz = Math.floor(cell / n);
  for (let step = 0; step < LOOKAHEAD && d !== FIELD_GOAL && d !== FIELD_NONE; step++) {
    const nx = tx + (DIR_X[d] as number);
    const nz = tz + (DIR_Z[d] as number);
    const next = nz * n + nx;
    if (!lineClear(mv, cx, cz, nx * q8 + (q8 >> 1), nz * q8 + (q8 >> 1))) break;
    tx = nx;
    tz = nz;
    d = fieldDir(mv.flow, slot, next);
  }
  stepToward(w, id, tx * q8 + (q8 >> 1), tz * q8 + (q8 >> 1));
  mv.moved++;
}

/**
 * True when every sample along the Q8 segment (one per SQUAD_SPEED, so the position the squad
 * will actually reach this tick is one of them) is on ground with room for
 * SQUAD_NEED. Allocation-free; the samples are integer interpolations, so it is deterministic.
 */
function lineClear(mv: Movement, x0: number, z0: number, x1: number, z1: number): boolean {
  const g = mv.grid;
  const q8 = g.cellM * 256;
  const dist = hypot(x1 - x0, z1 - z0);
  const clearance = mv.pathfinder.clearance;
  // Sample i is where the squad would be after i steps; sample 1 is exactly stepToward's result.
  for (let i = 1; i * SQUAD_SPEED < dist; i++) {
    const x = x0 + idiv((x1 - x0) * i * SQUAD_SPEED, dist);
    const z = z0 + idiv((z1 - z0) * i * SQUAD_SPEED, dist);
    const cx = Math.floor(x / q8);
    const cz = Math.floor(z / q8);
    if (cx < 0 || cz < 0 || cx >= g.cells || cz >= g.cells) return false;
    if ((clearance[cz * g.cells + cx] as number) < SQUAD_NEED) return false;
  }
  return true;
}

/** The squad reached the last waypoint of its path: continue a cut path, or finish the order. */
function finishLeg(w: World, mv: Movement, id: number, h: number): void {
  const pf = mv.pathfinder;
  const q = w.squads;
  if (pf.partial[h] === 1) {
    const gx = pf.reqGoalX[h] as number;
    const gz = pf.reqGoalZ[h] as number;
    releasePath(pf, h);
    const next = requestPath(
      pf,
      q.centreX[id] as number,
      q.centreZ[id] as number,
      gx,
      gz,
      SQUAD_NEED,
    );
    q.pathHandle[id] = next >= 0 ? next : NONE; // NONE: pathing asks again next tick
    return;
  }
  arrived(w, mv, id);
}

/** True when the Q8 position is outside the map or on impassable ground. */
function blockedAt(g: NavGrid, x: number, z: number): boolean {
  const q = g.cellM * 256;
  const cx = Math.floor(x / q);
  const cz = Math.floor(z / q);
  if (cx < 0 || cz < 0 || cx >= g.cells || cz >= g.cells) return true;
  return g.cost[cz * g.cells + cx] === COST_BLOCKED;
}

/** Soldiers that fit side by side at the squad centre, from the room to the nearest wall. */
function roomAt(g: NavGrid, clearance: Uint8Array, x: number, z: number): number {
  const q = g.cellM * 256;
  const cx = Math.floor(x / q);
  const cz = Math.floor(z / q);
  if (cx < 0 || cz < 0 || cx >= g.cells || cz >= g.cells) return 1;
  const c = clearance[cz * g.cells + cx] as number;
  // c cells to the nearest wall each side: free width is about (2c - 1) cells.
  return roomForWidth((2 * c - 1) * q);
}

function steerSystem(w: World, mv: Movement): void {
  const s = w.soldiers;
  const q = w.squads;
  const g = mv.grid;
  const clearance = mv.pathfinder.clearance;
  rebuildSpatialHash(mv.hash, s.posX, s.posZ, w.soldierCount);
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const count = q.count[id] as number;
    if (count === 0) continue;
    const first = q.first[id] as number;
    const facing = q.facing[id] as number;
    const c = cos(facing); // Q16
    const sn = sin(facing);
    const cx = q.centreX[id] as number;
    const cz = q.centreZ[id] as number;
    let room = roomAt(g, clearance, cx, cz);
    const frontage = q.frontage[id] as number;
    if (frontage > 0) room = Math.min(room, roomForWidth(frontage * FRONTAGE_UNIT_Q8));
    const formation = q.formation[id] as number;
    for (let i = first; i < first + count; i++) {
      slotOffset(formation, count, room, s.slot[i] as number, mv.slot);
      const f = mv.slot[0] as number;
      const l = mv.slot[1] as number;
      // Forward is (sin h, -cos h) and right is (cos h, sin h) for heading h.
      const tx = cx + ((f * sn + l * c) >> 16);
      const tz = cz + ((l * sn - f * c) >> 16);
      const ox = s.posX[i] as number;
      const oz = s.posZ[i] as number;
      let dx = tx - ox;
      let dz = tz - oz;
      const dist = hypot(dx, dz);
      let nx: number;
      let nz: number;
      let walking = ANIM_IDLE;
      if (dist > SNAP_DISTANCE) {
        nx = tx;
        nz = tz;
      } else {
        if (dist > SOLDIER_SPEED) {
          dx = idiv(dx * SOLDIER_SPEED, dist);
          dz = idiv(dz * SOLDIER_SPEED, dist);
        }
        if (dx !== 0 || dz !== 0) walking = ANIM_WALK;
        nx = ox + dx;
        nz = oz + dz;
        // Separation from close neighbours.
        const found = queryRadius(mv.hash, s.posX, s.posZ, ox, oz, SEPARATION_RADIUS, mv.near);
        let px = 0;
        let pz = 0;
        for (let k = 0; k < found; k++) {
          const j = mv.near[k] as number;
          if (j === i) continue;
          const ex = ox - (s.posX[j] as number);
          const ez = oz - (s.posZ[j] as number);
          const d = hypot(ex, ez);
          if (d === 0) {
            // Exactly stacked: split by index so the pair separates deterministically.
            px += i < j ? MAX_PUSH : -MAX_PUSH;
            continue;
          }
          const push = idiv((SEPARATION_RADIUS - d) * MAX_PUSH, SEPARATION_RADIUS);
          px += idiv(ex * push, d);
          pz += idiv(ez * push, d);
        }
        nx += px > MAX_PUSH ? MAX_PUSH : px < -MAX_PUSH ? -MAX_PUSH : px;
        nz += pz > MAX_PUSH ? MAX_PUSH : pz < -MAX_PUSH ? -MAX_PUSH : pz;
      }
      // Never enter impassable ground: slide along an axis, or stay.
      if (blockedAt(g, nx, nz)) {
        if (!blockedAt(g, nx, oz)) nz = oz;
        else if (!blockedAt(g, ox, nz)) nx = ox;
        else {
          nx = ox;
          nz = oz;
        }
      }
      s.posX[i] = nx;
      s.posZ[i] = nz;
      s.heading[i] = facing;
      s.animState[i] = walking;
    }
  }
}

/**
 * Places every soldier of squad `id` on its formation slot at once. Scenarios call this after
 * creating a squad so it starts formed instead of walking out from its centre.
 */
export function placeSquad(w: World, mv: Movement, id: number): void {
  mv.haltUntil[id] = 0;
  const q = w.squads;
  const s = w.soldiers;
  const count = q.count[id] as number;
  const first = q.first[id] as number;
  const facing = q.facing[id] as number;
  const c = cos(facing);
  const sn = sin(facing);
  const room = roomAt(
    mv.grid,
    mv.pathfinder.clearance,
    q.centreX[id] as number,
    q.centreZ[id] as number,
  );
  for (let i = first; i < first + count; i++) {
    slotOffset(q.formation[id] as number, count, room, s.slot[i] as number, mv.slot);
    const f = mv.slot[0] as number;
    const l = mv.slot[1] as number;
    s.posX[i] = (q.centreX[id] as number) + ((f * sn + l * c) >> 16);
    s.posZ[i] = (q.centreZ[id] as number) + ((l * sn - f * c) >> 16);
    s.heading[i] = facing;
  }
}

/**
 * A spot for a new squad near (x, z) (Q8): the point itself if it has room for a squad, else
 * the nearest of a spiral of candidate points 8 m apart. Scenarios use it to place squads on
 * maps with walls. Returns false when nothing is free within 12 rings.
 */
export function findOpenSpot(mv: Movement, x: number, z: number, out: Int32Array): boolean {
  const g = mv.grid;
  const q8 = g.cellM * 256;
  const step = 2048; // 8 m
  for (let ring = 0; ring <= 12; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if ((dx < 0 ? -dx : dx) !== ring && (dz < 0 ? -dz : dz) !== ring) continue;
        const px = x + dx * step;
        const pz = z + dz * step;
        const cx = Math.floor(px / q8);
        const cz = Math.floor(pz / q8);
        if (cx < 0 || cz < 0 || cx >= g.cells || cz >= g.cells) continue;
        if ((mv.pathfinder.clearance[cz * g.cells + cx] as number) >= 3) {
          out[0] = px;
          out[1] = pz;
          return true;
        }
      }
    }
  }
  return false;
}
