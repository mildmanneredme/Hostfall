import { CommandType } from '../commands';
import { angleDiff, headingX, headingZ, isqrt, TRIG_ONE } from '../core/fixed';
import { giveOrder } from '../core/commandQueue';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { MAX_SQUADS, NONE, ORDER_RING, type World } from '../core/world';
import { Formation } from '../nav/formation';
import type { Combat } from './targeting';

/**
 * Morale, rout and rally, battle lines and officers (docs/02 Compact mechanics 3 and 4).
 *
 * Morale is kept as a loss from full: `moraleLost` runs from 0 (full, the state of a new squad) to
 * {@link MORALE_MAX} (0 Morale, routed). Units are tenths of a Morale point, so the design's
 * "Morale 0 to 100" is 1000 here. A hit costs {@link HIT_LOSS} plus {@link KILL_LOSS} per soldier
 * killed (plus any `extra`, such as a volley's), doubled for a flank or rear attack, then reduced by the target's resistance: 15% in a
 * battle line and 25% with an officer attached. A squad that breaks drags down friendly squads
 * within {@link CONTAGION_RADIUS}. Out of supply (starved of ammunition) a squad loses morale
 * steadily instead of recovering.
 *
 * A routed squad drops its target, ignores player orders (`queue.locked`) and runs from the enemy
 * that broke it. It rallies at {@link RALLY_AT} loss (40 Morale) once it has not been hit for
 * {@link RALLY_QUIET} ticks and is either inside its supply net or has an officer with it.
 */

export const MORALE_MAX = 1000;
export const HIT_LOSS = 10;
export const KILL_LOSS = 40;
export const BATTLE_LINE_RESIST_PCT = 15;
export const OFFICER_RESIST_PCT = 25;
/** Friendly squads within 25 m of a squad that breaks lose 15 Morale. */
export const CONTAGION_RADIUS = 25 * 256;
export const CONTAGION_LOSS = 150;
/** Recovery and starvation drain per second, in tenths of a Morale point. */
export const RECOVER_PER_SEC = 10;
export const STARVE_PER_SEC = 10;
/** A squad recovers only after this many ticks without being hit. */
export const RECOVER_AFTER = 50;
/** A routed squad rallies after this many ticks without being hit, at 40 Morale. */
export const RALLY_QUIET = 100;
export const RALLY_AT = 600;
/** How far a routed squad runs from its attacker, Q8 (40 m). */
export const FLEE_Q8 = 40 * 256;

/** Battle line: touching Line-formation squads side by side, facings within 45 degrees. */
export const LINE_GAP_Q8 = 48 * 256;
export const LINE_DEPTH_Q8 = 12 * 256;
export const LINE_FACING = 8192;
/** An officer attaches to the nearest idle friendly squad within this reach, Q8 (12 m). */
export const OFFICER_REACH_Q8 = 12 * 256;
/** Marks the officer's own follow order, so a player order can be told apart from it. */
export const FOLLOW_MARK = 0xfffe;

const STAGGER = 10;
/** damage.ts `Arc.Front`, repeated here to keep the modules free of an import cycle. */
const ARC_FRONT = 0;

/**
 * Applies a hit's morale cost to `t` and routs it when it reaches zero. `arc` is the arc the damage
 * was taken from (after battle-line cover); the point (`fromX`, `fromZ`) is where the hit came from,
 * the direction a broken squad runs away from. Officers lose no morale: they are banner bearers.
 */
export function moraleHit(
  w: World,
  c: Combat,
  t: number,
  arc: number,
  killed: number,
  fromX: number,
  fromZ: number,
  extra = 0,
): void {
  const q = w.squads;
  c.lastHit[t] = w.tick;
  if (c.units.officer[q.unitType[t] as number] === 1) return;
  let loss = HIT_LOSS + KILL_LOSS * killed + extra;
  if (arc !== ARC_FRONT) loss *= 2;
  let resist = 0;
  if (c.battle[t] === 1) resist += BATTLE_LINE_RESIST_PCT;
  if (c.escorted[t] === 1) resist += OFFICER_RESIST_PCT;
  loss = Math.max(1, Math.trunc((loss * (100 - resist)) / 100));
  if (c.routed[t] === 1) return;
  const lost = Math.min(MORALE_MAX, (c.moraleLost[t] as number) + loss);
  c.moraleLost[t] = lost;
  if (lost >= MORALE_MAX) rout(w, c, t, fromX, fromZ);
}

function rout(w: World, c: Combat, id: number, ax: number, az: number): void {
  const q = w.squads;
  c.routed[id] = 1;
  q.target[id] = NONE;
  const cx = q.centreX[id] as number;
  const cz = q.centreZ[id] as number;
  const dx = cx - ax;
  const dz = cz - az;
  const d = Math.max(1, isqrt(dx * dx + dz * dz));
  const x = Math.max(0, Math.min(c.mv.mapQ8, cx + Math.trunc((dx * FLEE_Q8) / d)));
  const z = Math.max(0, Math.min(c.mv.mapQ8, cz + Math.trunc((dz * FLEE_Q8) / d)));
  c.pursuing[id] = 0;
  giveOrder(w, id, CommandType.Retreat, x, z, NONE, false);
  // The rout spreads to nearby friends.
  const o = q.owner[id] as number;
  const r2 = CONTAGION_RADIUS * CONTAGION_RADIUS;
  for (let k = 0; k < w.squadOrderLen; k++) {
    const f = w.squadOrder[k] as number;
    if (
      f === id ||
      q.owner[f] !== o ||
      c.routed[f] === 1 ||
      c.units.officer[q.unitType[f] as number] === 1
    )
      continue;
    const fx = (q.centreX[f] as number) - cx;
    const fz = (q.centreZ[f] as number) - cz;
    if (fx * fx + fz * fz > r2) continue;
    const lost = Math.min(MORALE_MAX - 1, (c.moraleLost[f] as number) + CONTAGION_LOSS);
    c.moraleLost[f] = lost;
  }
}

function inBattleLine(w: World, c: Combat, id: number): boolean {
  const q = w.squads;
  if (q.formation[id] !== Formation.Line || c.routed[id] === 1) return false;
  const o = q.owner[id] as number;
  const fa = q.facing[id] as number;
  const cx = q.centreX[id] as number;
  const cz = q.centreZ[id] as number;
  // Unit vector of the squad's facing (Q16): the "forward" axis; lateral is across it.
  const fx = headingX(fa);
  const fz = headingZ(fa);
  for (let k = 0; k < w.squadOrderLen; k++) {
    const n = w.squadOrder[k] as number;
    if (n === id || q.owner[n] !== o || q.formation[n] !== Formation.Line || c.routed[n] === 1)
      continue;
    if (c.units.unarmed[q.unitType[n] as number] === 1) continue;
    if (Math.abs(angleDiff(fa, q.facing[n] as number)) > LINE_FACING) continue;
    const dx = (q.centreX[n] as number) - cx;
    const dz = (q.centreZ[n] as number) - cz;
    if (dx * dx + dz * dz > LINE_GAP_Q8 * LINE_GAP_Q8) continue;
    // Side by side: little offset along the facing.
    const along = Math.trunc((dx * fx + dz * fz) / TRIG_ONE);
    if (Math.abs(along) <= LINE_DEPTH_Q8) return true;
  }
  return false;
}

function officerSystem(w: World, c: Combat, id: number): void {
  const q = w.squads;
  const o = q.owner[id] as number;
  let host = c.host[id] as number;
  if (host !== NONE && (q.alive[host] === 0 || q.owner[host] !== o)) {
    host = NONE;
    c.host[id] = NONE;
  }
  const len = q.orderLen[id] as number;
  if (host !== NONE && len > 0) {
    const at = id * ORDER_RING + (q.orderHead[id] as number);
    // A player order that is not the officer's own follow order sets it free.
    if (q.orderArg[at] !== FOLLOW_MARK) {
      c.host[id] = NONE;
      host = NONE;
    }
  }
  if (host === NONE) {
    if (len > 0) return;
    const cx = q.centreX[id] as number;
    const cz = q.centreZ[id] as number;
    let best = NONE;
    let bestD = OFFICER_REACH_Q8 * OFFICER_REACH_Q8 + 1;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const s = w.squadOrder[k] as number;
      if (s === id || q.owner[s] !== o || c.units.officer[q.unitType[s] as number] === 1) continue;
      if (c.units.unarmed[q.unitType[s] as number] === 1) continue;
      const dx = (q.centreX[s] as number) - cx;
      const dz = (q.centreZ[s] as number) - cz;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best === NONE) return;
    c.host[id] = best;
    host = best;
  }
  const dx = (q.centreX[host] as number) - (q.centreX[id] as number);
  const dz = (q.centreZ[host] as number) - (q.centreZ[id] as number);
  if (dx * dx + dz * dz > 4 * 256 * 4 * 256) {
    giveOrder(
      w,
      id,
      CommandType.Move,
      q.centreX[host] as number,
      q.centreZ[host] as number,
      FOLLOW_MARK,
      false,
    );
  }
}

function moraleSystem(w: World, c: Combat): void {
  const q = w.squads;
  const phase = w.tick % STAGGER;
  if (phase === 0) {
    // Escorts are recomputed from the officers' hosts each cycle.
    for (let id = 0; id < MAX_SQUADS; id++) c.escorted[id] = 0;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      const h = c.host[id] as number;
      if (h !== NONE && c.units.officer[q.unitType[id] as number] === 1 && q.alive[h] === 1) {
        c.escorted[h] = 1;
      }
    }
  }
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    if (id % STAGGER !== phase) continue;
    const ut = q.unitType[id] as number;
    if (c.units.officer[ut] === 1) {
      officerSystem(w, c, id);
      continue;
    }
    c.battle[id] = inBattleLine(w, c, id) ? 1 : 0;
    const quiet = w.tick - (c.lastHit[id] as number);
    if (c.routed[id] === 1) {
      if (quiet >= RALLY_QUIET && (c.unsupplied[id] === 0 || c.escorted[id] === 1)) {
        c.routed[id] = 0;
        c.moraleLost[id] = RALLY_AT;
      }
      continue;
    }
    const lost = c.moraleLost[id] as number;
    if (c.halfRate[id] === 1) {
      // Out of ammunition: morale drains, but never to a rout on its own.
      c.moraleLost[id] = Math.min(MORALE_MAX - 1, lost + STARVE_PER_SEC);
    } else if (lost > 0 && quiet >= RECOVER_AFTER) {
      c.moraleLost[id] = Math.max(0, lost - RECOVER_PER_SEC);
    }
  }
}

/**
 * Registers the morale system in the FactionState phase (after damage) and locks routed squads
 * against player orders.
 */
export function registerMorale(sim: Sim, c: Combat): void {
  registerSystem(sim, 'morale', Phase.FactionState, (w) => moraleSystem(w, c));
  const prev = sim.queue.locked;
  sim.queue.locked = (w, id) => c.routed[id] === 1 || (prev !== null && prev(w, id));
}
