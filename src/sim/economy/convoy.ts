import { CommandType, MAX_PLAYERS } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { MAX_SQUADS, MAX_STRUCTURES, type World } from '../core/world';
import { FLUX_SCALE, isComplete, type Economy } from './economy';

/**
 * Convoys (docs/02, Halden Compact mechanic 2). Flux from a Wellspring held by a convoyed
 * structure (a Depot) piles up in that structure's stock and does not count as the owner's until
 * a Convoy squad has driven it to an anchor. Convoys work on their own, one at a time per Depot:
 *
 * - idle (phase 0): picks the lowest-numbered finished Depot of its owner with at least
 *   {@link MIN_LOAD} in stock and no Convoy already on its way, and drives there;
 * - to the Depot (phase 1): on arrival loads up to {@link CARRY_PER_SOLDIER} per soldier;
 * - to the anchor (phase 2): picks the nearest finished anchor and credits the cargo on arrival.
 *
 * A Convoy that is destroyed takes its cargo with it; a Depot that is destroyed takes its stock.
 * The only order a player may give a Convoy is Halt (toggle): the command queue rejects every other
 * command for Convoy squads. Resuming from Halt re-drives the route at once.
 */

/** Flux (whole) a single soldier of a Convoy squad carries. */
export const CARRY_PER_SOLDIER = 20;
/** Smallest stock worth a trip, in Flux units (1/{@link FLUX_SCALE}). */
export const MIN_LOAD = 10 * FLUX_SCALE;
export const CONVOY_REFRESH = 5;
/** Ticks between route re-sends to a moving, un-halted Convoy (a multiple of {@link CONVOY_REFRESH}). */
export const REORDER_TICKS = 50;
const REORDER_SLOTS = REORDER_TICKS / CONVOY_REFRESH;
/** A Convoy has arrived within this many metres (Q8) of a structure's edge. */
const ARRIVE = 8 * 256;

const NO_STRUCT = 0xffff;

function reach(e: Economy, w: World, i: number): number {
  return (e.structRadius[w.structures.kind[i] as number] as number) + ARRIVE;
}

function inReach(w: World, e: Economy, id: number, i: number): boolean {
  const dx = (w.squads.centreX[id] as number) - (w.structures.posX[i] as number);
  const dz = (w.squads.centreZ[id] as number) - (w.structures.posZ[i] as number);
  const r = reach(e, w, i);
  return dx * dx + dz * dz <= r * r;
}

function drive(w: World, id: number, i: number): void {
  giveOrder(
    w,
    id,
    CommandType.Move,
    w.structures.posX[i] as number,
    w.structures.posZ[i] as number,
    0xffff,
    false,
  );
}

/** Nearest finished anchor of `owner` to the squad, or -1. */
function nearestAnchor(w: World, e: Economy, id: number, owner: number): number {
  const st = w.structures;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0 || st.owner[i] !== owner) continue;
    if (e.structAnchor[st.kind[i] as number] === 0 || !isComplete(w, e, i)) continue;
    const dx = (w.squads.centreX[id] as number) - (st.posX[i] as number);
    const dz = (w.squads.centreZ[id] as number) - (st.posZ[i] as number);
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function carrierValid(w: World, e: Economy, depot: number): boolean {
  const c = e.depotCarrier[depot] as number;
  return (
    c < MAX_SQUADS &&
    w.squads.alive[c] === 1 &&
    e.convPhase[c] === 1 &&
    e.convHalt[c] === 0 &&
    e.convTarget[c] === depot &&
    e.unitConvoy[w.squads.unitType[c] as number] === 1
  );
}

function convoySystem(w: World, e: Economy): void {
  const q = w.squads;
  const st = w.structures;
  if (w.tick % CONVOY_REFRESH !== 0) return;
  for (let id = 0; id < MAX_SQUADS; id++) {
    if (
      q.alive[id] === 0 &&
      (e.convPhase[id] !== 0 || e.convCargo[id] !== 0 || e.convHalt[id] !== 0)
    ) {
      // The cargo of a destroyed Convoy is lost, and its id is reused clean.
      e.convPhase[id] = 0;
      e.convCargo[id] = 0;
      e.convHalt[id] = 0;
    }
  }
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    const ut = q.unitType[id] as number;
    if (e.unitConvoy[ut] === 0) continue;
    const owner = q.owner[id] as number;
    if (owner >= MAX_PLAYERS || e.convHalt[id] === 1) continue;
    const phase = e.convPhase[id] as number;
    if (phase === 0) {
      let pick = -1;
      for (let i = 0; i < st.alive.length && pick < 0; i++) {
        if (st.alive[i] === 0 || st.owner[i] !== owner) continue;
        if (e.structConvoyed[st.kind[i] as number] === 0 || !isComplete(w, e, i)) continue;
        if ((e.depotStock[i] as number) < MIN_LOAD || carrierValid(w, e, i)) continue;
        pick = i;
      }
      if (pick >= 0) {
        e.convPhase[id] = 1;
        e.convTarget[id] = pick;
        e.depotCarrier[pick] = id;
        drive(w, id, pick);
      }
    } else if (phase === 1) {
      const d = e.convTarget[id] as number;
      if (st.alive[d] === 0 || st.owner[d] !== owner) {
        e.convPhase[id] = 0;
      } else if (inReach(w, e, id, d)) {
        const cap = CARRY_PER_SOLDIER * FLUX_SCALE * (q.count[id] as number);
        const load = Math.min(cap, e.depotStock[d] as number);
        e.depotStock[d] = (e.depotStock[d] as number) - load;
        e.convCargo[id] = load;
        e.depotCarrier[d] = NO_STRUCT;
        const a = nearestAnchor(w, e, id, owner);
        if (a >= 0) {
          e.convPhase[id] = 2;
          e.convTarget[id] = a;
          drive(w, id, a);
        } else {
          e.convPhase[id] = 2;
          e.convTarget[id] = NO_STRUCT;
        }
      } else if ((w.tick / CONVOY_REFRESH + id) % REORDER_SLOTS === 0) {
        drive(w, id, d);
      }
    } else {
      let a = e.convTarget[id] as number;
      if (a >= MAX_STRUCTURES || st.alive[a] === 0 || st.owner[a] !== owner) {
        a = nearestAnchor(w, e, id, owner);
        if (a >= 0) {
          e.convTarget[id] = a;
          drive(w, id, a);
        }
      }
      if (a >= 0 && a < MAX_STRUCTURES && st.alive[a] === 1) {
        if (inReach(w, e, id, a)) {
          e.flux[owner] = (e.flux[owner] as number) + (e.convCargo[id] as number);
          e.convCargo[id] = 0;
          e.convPhase[id] = 0;
        } else if ((w.tick / CONVOY_REFRESH + id) % REORDER_SLOTS === 0) {
          drive(w, id, a);
        }
      }
    }
  }
}

/** Halt (or resume) each named Convoy squad of `player`. Returns true when at least one changed. */
function halt(
  w: World,
  e: Economy,
  player: number,
  squads: Uint16Array,
  base: number,
  n: number,
): boolean {
  let any = false;
  for (let k = 0; k < n; k++) {
    const id = squads[base + k] as number;
    if (id >= MAX_SQUADS || w.squads.alive[id] === 0 || w.squads.owner[id] !== player) continue;
    if (e.unitConvoy[w.squads.unitType[id] as number] === 0) continue;
    e.convHalt[id] = e.convHalt[id] === 1 ? 0 : 1;
    if (e.convHalt[id] === 1) {
      giveOrder(w, id, CommandType.Hold, 0, 0, 0xffff, false);
    } else {
      const t = e.convTarget[id] as number;
      const ph = e.convPhase[id] as number;
      if ((ph === 1 || ph === 2) && t < MAX_STRUCTURES && w.structures.alive[t] === 1) {
        drive(w, id, t);
      }
    }
    any = true;
  }
  return any;
}

/**
 * Registers the convoy system (after the economy and production, so it sees this tick's stock) and
 * the Halt command, chained onto any command extension already installed.
 */
export function registerConvoys(sim: Sim, e: Economy): void {
  registerSystem(sim, 'convoys', Phase.Production, (w) => convoySystem(w, e));
  const prevLock = sim.queue.locked;
  sim.queue.locked = (w, id) =>
    e.unitConvoy[w.squads.unitType[id] as number] === 1 || (prevLock !== null && prevLock(w, id));
  const prev = sim.queue.extension;
  sim.queue.extension = (w, type, player, squads, base, n, x, z, arg, flags) => {
    if (type === CommandType.Halt) return halt(w, e, player, squads, base, n);
    return prev !== null ? prev(w, type, player, squads, base, n, x, z, arg, flags) : false;
  };
}
