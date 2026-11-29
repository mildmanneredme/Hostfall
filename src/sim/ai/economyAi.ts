import { mix } from '../core/hash';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { giveOrder } from '../core/commandQueue';
import { CommandType } from '../commands';
import { MAX_SQUADS, type World } from '../core/world';
import {
  NO_OWNER,
  QUEUE_LEN,
  TrainResult,
  build,
  enqueueSquad,
  isComplete,
  type Economy,
} from '../economy';
import type { Difficulty } from './skirmishAi';

/**
 * The AI's economy (M8-T2, first cut). It spends Flux the way a human does: through the same
 * calls the Train and Build commands make, never faster and with no hidden income.
 *
 * - **Income first.** Flux comes from Wellsprings, so before anything else it raises the cheapest
 *   structure that captures one on the Wellspring nearest its base, and trains one Convoy to carry
 *   the Flux home (Convoys then work on their own).
 * - **Army structure.** Once income is flowing, if it has no structure (finished or not) that
 *   trains army units, it raises the one that gets an army soonest, on the first free site near
 *   its base. A builder squad does the work: it trains one if it has none.
 * - **More income.** Once an army structure is training, it raises a Depot on the next free
 *   (neutral) Wellspring until it holds `level.depots` of them, with a Convoy for each. This is
 *   what separates the levels in a long match: the fights themselves are even.
 * - **Training.** Every `think` ticks, each finished structure with queue room trains the army
 *   unit type the AI has least of, if Flux covers it and the squad fits under the Command Point
 *   cap counting what is already queued (so Flux is never locked up in a stalled queue). Builders
 *   and unarmed logistics units are not army.
 *
 * It claims one Wellspring; further expansion, defence of the Depot and attacking structures come
next.
 */

interface Level {
  /** Ticks between looks at the structures. */
  think: number;
  /** Squads each structure may have queued at once. */
  queue: number;
  /** Wellsprings the AI works toward holding (each needs its own Depot and a Convoy). */
  depots: number;
}

export const ECONOMY_LEVELS: Record<Difficulty, Level> = {
  easy: { think: 60, queue: 1, depots: 1 },
  normal: { think: 20, queue: 2, depots: 3 },
  hard: { think: 10, queue: 3, depots: 3 },
};

/** Candidate building sites around the base, in metres. Tried in order. */
const SITES: readonly (readonly [number, number])[] = [
  [14, 0],
  [0, 14],
  [-14, 0],
  [0, -14],
  [20, 20],
  [-20, 20],
  [20, -20],
  [-20, -20],
  [30, 0],
  [0, 30],
  [-30, 0],
  [0, -30],
];

export interface EconomyAi {
  readonly player: number;
  readonly level: Level;
  /** Squads trained so far, by unit type: the composition counter. */
  readonly trained: Uint32Array;
  /** Per unit type: 1 for army (armed, not a builder). */
  readonly army: Uint8Array;
  /** The structure kind that gets an army soonest (see `createEconomyAi`), or -1. */
  readonly armyKind: number;
  /** The cheapest structure kind that captures Wellsprings, or -1. */
  readonly incomeKind: number;
  /** The Convoy unit type, or -1. */
  readonly convoyType: number;
  /** +1 or -1: building sites are mirrored through the base for the far corner. */
  readonly dir: 1 | -1;
  /** The base the sites are measured from, Q8. */
  readonly homeX: number;
  readonly homeZ: number;
  /** Scratch for the Build command's squad list. Not state. */
  readonly one: Uint16Array;
}

export function createEconomyAi(
  player: number,
  difficulty: Difficulty,
  e: Economy,
  unarmed: ArrayLike<number>,
  homeX: number,
  homeZ: number,
  dir: 1 | -1 = 1,
): EconomyAi {
  const units = e.unitCost.length;
  const kinds = e.structHp.length;
  const army = new Uint8Array(units);
  for (let u = 0; u < units; u++) {
    army[u] = e.builder[u] === 0 && unarmed[u] === 0 ? 1 : 0;
  }
  // The structure that gets an army fastest: cheapest structure plus its cheapest army unit.
  let armyKind = -1;
  let best = Infinity;
  for (let k = 0; k < kinds; k++) {
    if (e.structAnchor[k] === 1) continue;
    let cheapest = Infinity;
    for (let u = 0; u < units; u++) {
      if (army[u] === 1 && e.canBuild[u * kinds + k] === 1) {
        cheapest = Math.min(cheapest, e.unitCost[u] as number);
      }
    }
    const total = (e.structCost[k] as number) + cheapest;
    if (total < best) {
      best = total;
      armyKind = k;
    }
  }
  let incomeKind = -1;
  for (let k = 0; k < kinds; k++) {
    if (e.structCaptures[k] !== 1) continue;
    if (incomeKind < 0 || (e.structCost[k] as number) < (e.structCost[incomeKind] as number)) {
      incomeKind = k;
    }
  }
  let convoyType = -1;
  for (let u = 0; u < units && convoyType < 0; u++) if (e.unitConvoy[u] === 1) convoyType = u;
  return {
    player,
    level: ECONOMY_LEVELS[difficulty],
    trained: new Uint32Array(units),
    army,
    armyKind,
    incomeKind,
    convoyType,
    homeX,
    dir,
    homeZ,
    one: new Uint16Array(1),
  };
}

/** Registers the economy AI in the Ai phase and joins its state to the sim hash. */
export function registerEconomyAi(sim: Sim, ai: EconomyAi, e: Economy): void {
  registerSystem(sim, `ai-economy-${ai.player}`, Phase.Ai, (w) => economySystem(w, sim, ai, e));
  sim.hashers.push((_w, h) => {
    for (let t = 0; t < ai.trained.length; t++) h = mix(h, ai.trained[t] as number);
    return h;
  });
}

/** Command Points of the squads waiting in `player`'s production queues. */
function queuedCp(w: World, e: Economy, player: number): number {
  let cp = 0;
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
    const n = e.queueLen[i] as number;
    for (let k = 0; k < n; k++) {
      const unit = e.queue[i * QUEUE_LEN + k] as number;
      cp += e.unitCp[unit] as number;
    }
  }
  return cp;
}

/** Whether the player has a structure of `kind`, finished or not. */
function hasKind(w: World, player: number, kind: number): boolean {
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 1 && w.structures.owner[i] === player && w.structures.kind[i] === kind) {
      return true;
    }
  }
  return false;
}

/** The lowest-numbered live builder squad of `player`, or -1. */
function findBuilder(w: World, e: Economy, player: number): number {
  const q = w.squads;
  for (let id = 0; id < MAX_SQUADS; id++) {
    if (q.alive[id] === 1 && q.owner[id] === player && e.builder[q.unitType[id] as number] === 1) {
      return id;
    }
  }
  return -1;
}

/** Whether some structure of `player` has a builder queued. */
function builderQueued(w: World, e: Economy, player: number): boolean {
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
    for (let k = 0; k < (e.queueLen[i] as number); k++) {
      if (e.builder[e.queue[i * QUEUE_LEN + k] as number] === 1) return true;
    }
  }
  return false;
}

/** Whether the player has a finished structure of `kind`. */
function hasFinished(w: World, e: Economy, player: number, kind: number): boolean {
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (
      alive[i] === 1 &&
      w.structures.owner[i] === player &&
      w.structures.kind[i] === kind &&
      isComplete(w, e, i)
    ) {
      return true;
    }
  }
  return false;
}

/** Trains one builder at a structure that can, unless one is alive or queued. */
function trainBuilder(w: World, e: Economy, player: number): void {
  if (builderQueued(w, e, player)) return;
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
    for (let u = 0; u < e.builder.length; u++) {
      if (e.builder[u] !== 1) continue;
      if (enqueueSquad(w, e, player, i, u) === TrainResult.Ok) return;
    }
  }
}

/** Sends a builder to raise `kind` at the first site that takes it; false when none does. */
function raise(
  w: World,
  sim: Sim,
  ai: EconomyAi,
  e: Economy,
  kind: number,
  x: number,
  z: number,
  nearBase: boolean,
): boolean {
  const builder = findBuilder(w, e, ai.player);
  if (builder < 0) {
    trainBuilder(w, e, ai.player);
    return false;
  }
  ai.one[0] = builder;
  if (!nearBase) return build(w, e, sim, ai.player, ai.one, 0, 1, x, z, kind, false);
  for (let s = 0; s < SITES.length; s++) {
    const site = SITES[s] as readonly [number, number];
    const dx = site[0];
    const dz = site[1];
    if (
      build(
        w,
        e,
        sim,
        ai.player,
        ai.one,
        0,
        1,
        ai.homeX + ai.dir * dx * 256,
        ai.homeZ + ai.dir * dz * 256,
        kind,
        false,
      )
    ) {
      return true;
    }
  }
  return false;
}

/** Own structures of `kind`, finished or not. */
function countKind(w: World, player: number, kind: number): number {
  const alive = w.structures.alive;
  let n = 0;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 1 && w.structures.owner[i] === player && w.structures.kind[i] === kind) n++;
  }
  return n;
}

/** Whether this player already has an income structure, finished or not, on the spot. */
function hasDepotAt(w: World, ai: EconomyAi, x: number, z: number): boolean {
  const st = w.structures;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0 || st.owner[i] !== ai.player || st.kind[i] !== ai.incomeKind) continue;
    const dx = (st.posX[i] as number) - x;
    const dz = (st.posZ[i] as number) - z;
    if (Math.abs(dx) + Math.abs(dz) < 1024) return true; // within 4 m
  }
  return false;
}

/**
 * The Wellspring nearest the base that this player does not hold, or -1. With `neutralOnly`,
 * Wellsprings the enemy holds are left alone.
 */
function nearestWellspring(w: World, ai: EconomyAi, neutralOnly = false): number {
  const ws = w.wellsprings;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < ws.count; i++) {
    if (ws.owner[i] === ai.player) continue;
    if (
      neutralOnly &&
      (ws.owner[i] !== NO_OWNER || hasDepotAt(w, ai, ws.posX[i] as number, ws.posZ[i] as number))
    ) {
      continue;
    }
    const dx = (ws.posX[i] as number) - ai.homeX;
    const dz = (ws.posZ[i] as number) - ai.homeZ;
    const d = Math.abs(dx) + Math.abs(dz); // a cheap stand-in for distance, enough to order sites
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Number of live squads of the player's Convoy type, and whether one is queued. */
function convoys(w: World, e: Economy, ai: EconomyAi): number {
  let n = 0;
  const q = w.squads;
  for (let id = 0; id < MAX_SQUADS; id++) {
    if (q.alive[id] === 1 && q.owner[id] === ai.player && q.unitType[id] === ai.convoyType) n++;
  }
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== ai.player) continue;
    for (let k = 0; k < (e.queueLen[i] as number); k++) {
      if (e.queue[i * QUEUE_LEN + k] === ai.convoyType) n++;
    }
  }
  return n;
}

/** Whether some structure of the player already trains army units. */
function trainsArmy(w: World, e: Economy, ai: EconomyAi): boolean {
  const kinds = e.structHp.length;
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== ai.player) continue;
    for (let u = 0; u < ai.army.length; u++) {
      if (ai.army[u] === 1 && e.canBuild[u * kinds + (w.structures.kind[i] as number)] === 1) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Gets an unfinished structure of the player finished: sends an idle builder to it, or trains a
 * builder when none is left (a site is never abandoned when its builder dies).
 */
function tend(w: World, e: Economy, ai: EconomyAi): void {
  const st = w.structures;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0 || st.owner[i] !== ai.player || isComplete(w, e, i)) continue;
    const builder = findBuilder(w, e, ai.player);
    if (builder < 0) {
      trainBuilder(w, e, ai.player);
    } else if ((w.squads.orderLen[builder] as number) === 0) {
      giveOrder(
        w,
        builder,
        CommandType.Move,
        st.posX[i] as number,
        st.posZ[i] as number,
        0xffff,
        false,
      );
    }
    return;
  }
}

/** Income, then a Convoy, then an army structure: one step per call, in that order. */
function expand(w: World, sim: Sim, ai: EconomyAi, e: Economy): void {
  const player = ai.player;
  tend(w, e, ai);
  if (ai.incomeKind >= 0) {
    if (!hasKind(w, player, ai.incomeKind)) {
      const ws = nearestWellspring(w, ai);
      if (ws >= 0) {
        raise(
          w,
          sim,
          ai,
          e,
          ai.incomeKind,
          w.wellsprings.posX[ws] as number,
          w.wellsprings.posZ[ws] as number,
          false,
        );
      }
      return;
    }
    if (!hasFinished(w, e, player, ai.incomeKind)) return;
    if (ai.convoyType >= 0 && convoys(w, e, ai) === 0) {
      const alive = w.structures.alive;
      for (let i = 0; i < alive.length; i++) {
        if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
        if (enqueueSquad(w, e, player, i, ai.convoyType) === TrainResult.Ok) return;
      }
    }
  }
  if (ai.armyKind >= 0 && !hasKind(w, player, ai.armyKind) && !trainsArmy(w, e, ai)) {
    raise(w, sim, ai, e, ai.armyKind, 0, 0, true);
    return;
  }
  // More income once the army is under way: a Depot on the next free Wellspring, and a Convoy for
  // every Depot that stands.
  if (ai.incomeKind < 0 || !trainsArmy(w, e, ai)) return;
  const depots = countKind(w, player, ai.incomeKind);
  if (depots < ai.level.depots) {
    const ws = nearestWellspring(w, ai, true);
    if (ws >= 0) {
      raise(
        w,
        sim,
        ai,
        e,
        ai.incomeKind,
        w.wellsprings.posX[ws] as number,
        w.wellsprings.posZ[ws] as number,
        false,
      );
      return;
    }
  }
  if (ai.convoyType >= 0 && convoys(w, e, ai) < depots) {
    const alive = w.structures.alive;
    for (let i = 0; i < alive.length; i++) {
      if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
      if (enqueueSquad(w, e, player, i, ai.convoyType) === TrainResult.Ok) return;
    }
  }
}

function economySystem(w: World, sim: Sim, ai: EconomyAi, e: Economy): void {
  if (w.tick % ai.level.think !== 0) return;
  const player = ai.player;
  expand(w, sim, ai, e);
  const kinds = e.structHp.length;
  const units = e.unitCost.length;
  let reserved = (e.cpUsed[player] as number) + queuedCp(w, e, player);
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
    if ((e.queueLen[i] as number) >= ai.level.queue || !isComplete(w, e, i)) continue;
    // The buildable army type this AI has trained least of; ties go to the lower type.
    let pick = -1;
    for (let u = 0; u < units; u++) {
      if (ai.army[u] === 0) continue;
      if (e.canBuild[u * kinds + (w.structures.kind[i] as number)] === 0) continue;
      if (reserved + (e.unitCp[u] as number) > (e.cpCap[player] as number)) continue;
      if (pick < 0 || (ai.trained[u] as number) < (ai.trained[pick] as number)) pick = u;
    }
    if (pick < 0) continue;
    if (enqueueSquad(w, e, player, i, pick) === TrainResult.Ok) {
      ai.trained[pick] = (ai.trained[pick] as number) + 1;
      reserved += e.unitCp[pick] as number;
    }
  }
}
