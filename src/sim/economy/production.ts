import { CommandType } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { createSquad, MAX_SQUADS, type World } from '../core/world';
import { findOpenSpot, placeSquad, type Movement } from '../nav/movement';
import {
  canFieldSquad,
  FLUX_SCALE,
  isComplete,
  placeStructure,
  QUEUE_LEN,
  squadCp,
  type Economy,
} from './economy';

/**
 * Production (M7-T3): structure build queues, rally points, and the Build command that sends
 * builder squads to raise a structure. Structure commands carry the structure index in
 * `squadIds[0]` (see `CommandType.Train`).
 *
 * Flux is paid when a squad is queued and refunded when it is cancelled. The head of the queue
 * advances one tick per tick while the structure stands; at the end it waits, without losing
 * progress, until the player has the Command Points to field it.
 */

export const TrainResult = {
  Ok: 0,
  NoStructure: 1,
  NotYours: 2,
  Unfinished: 3,
  CannotBuild: 4,
  QueueFull: 5,
  CannotAfford: 6,
  Empty: 7,
} as const;

function check(w: World, e: Economy, player: number, i: number): number {
  if (i < 0 || i >= w.structures.alive.length || w.structures.alive[i] === 0) {
    return TrainResult.NoStructure;
  }
  if (w.structures.owner[i] !== player) return TrainResult.NotYours;
  if (!isComplete(w, e, i)) return TrainResult.Unfinished;
  return TrainResult.Ok;
}

/** Queues one squad of `unitType` at structure `i`, paying its cost. */
export function enqueueSquad(
  w: World,
  e: Economy,
  player: number,
  i: number,
  unitType: number,
): number {
  const bad = check(w, e, player, i);
  if (bad !== TrainResult.Ok) return bad;
  if (unitType < 0 || unitType >= e.unitCost.length) return TrainResult.CannotBuild;
  const kinds = e.structHp.length;
  if (e.canBuild[unitType * kinds + (w.structures.kind[i] as number)] === 0) {
    return TrainResult.CannotBuild;
  }
  const n = e.queueLen[i] as number;
  if (n >= QUEUE_LEN) return TrainResult.QueueFull;
  const cost = (e.unitCost[unitType] as number) * FLUX_SCALE;
  if ((e.flux[player] as number) < cost) return TrainResult.CannotAfford;
  e.flux[player] = (e.flux[player] as number) - cost;
  e.queue[i * QUEUE_LEN + n] = unitType;
  e.queueLen[i] = n + 1;
  return TrainResult.Ok;
}

/** Removes the last queued squad of structure `i` and refunds it. */
export function cancelLast(w: World, e: Economy, player: number, i: number): number {
  const bad = check(w, e, player, i);
  if (bad !== TrainResult.Ok) return bad;
  const n = e.queueLen[i] as number;
  if (n === 0) return TrainResult.Empty;
  const unit = e.queue[i * QUEUE_LEN + n - 1] as number;
  e.flux[player] = (e.flux[player] as number) + (e.unitCost[unit] as number) * FLUX_SCALE;
  e.queueLen[i] = n - 1;
  if (n === 1) e.queueTicks[i] = 0;
  return TrainResult.Ok;
}

/** Finished squads of structure `i` walk to (x, z), Q8. */
export function setRally(
  w: World,
  e: Economy,
  player: number,
  i: number,
  x: number,
  z: number,
): number {
  const bad = check(w, e, player, i);
  if (bad !== TrainResult.Ok) return bad;
  e.rallySet[i] = 1;
  e.rallyX[i] = x;
  e.rallyZ[i] = z;
  return TrainResult.Ok;
}

const spot = new Int32Array(2);

function productionSystem(w: World, e: Economy, mv: Movement): void {
  const st = w.structures;
  for (let i = 0; i < st.alive.length; i++) {
    const n = e.queueLen[i] as number;
    if (n === 0 || st.alive[i] === 0) continue;
    const player = st.owner[i] as number;
    const unit = e.queue[i * QUEUE_LEN] as number;
    if ((e.queueTicks[i] as number) < (e.unitBuild[unit] as number)) {
      e.queueTicks[i] = (e.queueTicks[i] as number) + 1;
      // The tick that completes the build is also the tick the squad appears.
      if ((e.queueTicks[i] as number) < (e.unitBuild[unit] as number)) continue;
    }
    // Ready: it appears once the player has room for it.
    const count = e.unitSquad[unit] as number;
    if (!canFieldSquad(e, player, unit, count)) continue;
    // Just south of the structure, moved to open ground inside the map; no room: wait.
    const wantZ =
      (st.posZ[i] as number) + (e.structRadius[st.kind[i] as number] as number) + 2 * 256;
    if (!findOpenSpot(mv, st.posX[i] as number, wantZ, spot)) continue;
    const id = createSquad(w, {
      owner: player,
      unitType: unit,
      count,
      hp: e.unitHp[unit] as number,
      x: spot[0] as number,
      z: spot[1] as number,
      facing: 0,
      formation: 0,
      stance: 0,
    });
    if (id < 0) continue; // the world is full: wait
    placeSquad(w, mv, id);
    // Count it now so two squads finishing on one tick cannot both slip under the cap.
    e.cpUsed[player] = (e.cpUsed[player] as number) + squadCp(e, unit, count);
    if (e.rallySet[i] === 1) {
      giveOrder(
        w,
        id,
        CommandType.Move,
        e.rallyX[i] as number,
        e.rallyZ[i] as number,
        0xffff,
        false,
      );
    }
    for (let k = 1; k < n; k++) {
      e.queue[i * QUEUE_LEN + k - 1] = e.queue[i * QUEUE_LEN + k] as number;
    }
    e.queueLen[i] = n - 1;
    e.queueTicks[i] = 0;
  }
}

function isMyBuilder(w: World, e: Economy, player: number, id: number): boolean {
  return (
    id < MAX_SQUADS &&
    w.squads.alive[id] === 1 &&
    w.squads.owner[id] === player &&
    e.builder[w.squads.unitType[id] as number] === 1
  );
}

/** The Build command: places the structure and walks the builder squads to it. */
export function build(
  w: World,
  e: Economy,
  sim: Sim,
  player: number,
  squads: Uint16Array,
  base: number,
  n: number,
  x: number,
  z: number,
  kind: number,
  queue: boolean,
): boolean {
  let any = false;
  for (let k = 0; k < n; k++) if (isMyBuilder(w, e, player, squads[base + k] as number)) any = true;
  if (!any) return false;
  if (placeStructure(w, e, sim, player, kind, x, z) < 0) return false;
  for (let k = 0; k < n; k++) {
    const id = squads[base + k] as number;
    if (isMyBuilder(w, e, player, id)) giveOrder(w, id, CommandType.Move, x, z, 0xffff, queue);
  }
  return true;
}

/**
 * Registers production and installs the structure commands on the sim's command queue, chained
 * onto any command extension already installed (abilities, convoys).
 */
export function registerProduction(sim: Sim, e: Economy, mv: Movement): void {
  registerSystem(sim, 'production', Phase.Production, (w) => productionSystem(w, e, mv));
  const prev = sim.queue.extension;
  sim.queue.extension = (w, type, player, squads, base, n, x, z, arg, flags) => {
    const first = squads[base] as number;
    switch (type) {
      case CommandType.Train:
        return enqueueSquad(w, e, player, first, arg) === TrainResult.Ok;
      case CommandType.CancelTrain:
        return cancelLast(w, e, player, first) === TrainResult.Ok;
      case CommandType.Rally:
        return setRally(w, e, player, first, x, z) === TrainResult.Ok;
      case CommandType.Build:
        return build(w, e, sim, player, squads, base, n, x, z, arg, (flags & 1) !== 0);
      default:
        return prev !== null ? prev(w, type, player, squads, base, n, x, z, arg, flags) : false;
    }
  };
}
