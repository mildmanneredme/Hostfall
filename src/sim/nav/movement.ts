import { CommandType } from '../commands';
import { angleDiff, cos, headingOf, hypot, idiv, sin } from '../core/fixed';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { NONE, ORDER_RING, type World } from '../core/world';
import { slotOffset, roomForWidth } from './formation';
import { COST_BLOCKED, type NavGrid } from './grid';
import {
  createPathfinder,
  PathStatus,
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
const ANIM_IDLE = 0;
const ANIM_WALK = 1;

export interface Movement {
  readonly grid: NavGrid;
  readonly pathfinder: Pathfinder;
  readonly hash: SpatialHash;
  readonly slot: Int32Array;
  readonly near: Int32Array;
  /** Squads that walked this tick, for tests. */
  moved: number;
}

export function createMovement(grid: NavGrid, capacity: number): Movement {
  const mapQ8 = grid.cells * grid.cellM * 256;
  return {
    grid,
    pathfinder: createPathfinder(grid),
    hash: createSpatialHash(mapQ8, mapQ8, capacity),
    slot: new Int32Array(2),
    near: new Int32Array(NEIGHBOURS),
    moved: 0,
  };
}

/** Registers the three systems on `sim`. */
export function registerMovement(sim: Sim, mv: Movement): void {
  registerSystem(sim, 'pathing', Phase.Pathing, (w) => pathingSystem(w, mv));
  registerSystem(sim, 'squad-move', Phase.Movement, (w) => squadMoveSystem(w, mv));
  registerSystem(sim, 'soldier-steer', Phase.Movement, (w) => steerSystem(w, mv));
}

function frontMove(w: World, id: number): number {
  const q = w.squads;
  if ((q.orderLen[id] as number) === 0) return -1;
  const at = id * ORDER_RING + (q.orderHead[id] as number);
  return q.orderKind[at] === CommandType.Move ? at : -1;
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

function pathingSystem(w: World, mv: Movement): void {
  const q = w.squads;
  const pf = mv.pathfinder;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const at = frontMove(w, id);
    if (at < 0) {
      dropPath(w, mv, id);
      continue;
    }
    const ox = q.orderX[at] as number;
    const oz = q.orderZ[at] as number;
    let h = q.pathHandle[id] as number;
    if (h !== NONE && (pf.reqGoalX[h] !== ox || pf.reqGoalZ[h] !== oz)) {
      dropPath(w, mv, id); // the order changed under the path
      h = NONE;
    }
    if (h === NONE) {
      const got = requestPath(
        pf,
        q.centreX[id] as number,
        q.centreZ[id] as number,
        ox,
        oz,
        SQUAD_NEED,
      );
      if (got >= 0) q.pathHandle[id] = got;
    }
  }
  stepPathfinder(pf);
}

function squadMoveSystem(w: World, mv: Movement): void {
  const q = w.squads;
  const pf = mv.pathfinder;
  mv.moved = 0;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const h = q.pathHandle[id] as number;
    if (h === NONE) continue;
    const status = pf.status[h];
    if (status === PathStatus.Failed) {
      // Nowhere to go (width class cannot get there): drop the order.
      dropPath(w, mv, id);
      if (frontMove(w, id) >= 0) popOrder(w, id);
      continue;
    }
    if (status !== PathStatus.Ready) continue; // still queued or searching: stand and wait
    const k = pf.cursor[h] as number;
    const wx = pathX(pf, h, k);
    const wz = pathZ(pf, h, k);
    const cx = q.centreX[id] as number;
    const cz = q.centreZ[id] as number;
    const dx = wx - cx;
    const dz = wz - cz;
    const dist = hypot(dx, dz);
    const target = headingOf(dx, dz);
    if (dist > 0) {
      const turn = angleDiff(q.facing[id] as number, target);
      const step = turn > SQUAD_TURN ? SQUAD_TURN : turn < -SQUAD_TURN ? -SQUAD_TURN : turn;
      q.facing[id] = ((q.facing[id] as number) + step) & 0xffff;
    }
    if (dist <= SQUAD_SPEED) {
      q.centreX[id] = wx;
      q.centreZ[id] = wz;
      pf.cursor[h] = k + 1;
      if (k + 1 >= pathLength(pf, h)) finishLeg(w, mv, id, h);
    } else {
      q.centreX[id] = cx + idiv(dx * SQUAD_SPEED, dist);
      q.centreZ[id] = cz + idiv(dz * SQUAD_SPEED, dist);
    }
    mv.moved++;
  }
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
  dropPath(w, mv, id);
  if (frontMove(w, id) >= 0) popOrder(w, id);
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
    const room = roomAt(g, clearance, cx, cz);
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
