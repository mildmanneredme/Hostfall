import { mix } from '../core/hash';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { MAX_SQUADS, type World } from '../core/world';
import { QUEUE_LEN, TrainResult, build, enqueueSquad, isComplete, type Economy } from '../economy';
import type { Difficulty } from './skirmishAi';

/**
 * The AI's economy (M8-T2, first cut). It spends Flux the way a human does: through the same
 * calls the Train and Build commands make, never faster and with no hidden income.
 *
 * - **Army structure.** If it has no structure (finished or not) that trains army units, it
 *   trains one builder and sends it to raise the cheapest structure that does, on the first free
 *   site near its base.
 * - **Training.** Every `think` ticks, each finished structure with queue room trains the army
 *   unit type the AI has least of, if Flux covers it and the squad fits under the Command Point
 *   cap counting what is already queued (so Flux is never locked up in a stalled queue). Builders
 *   and unarmed logistics units are not army.
 *
 * It does not claim Wellsprings yet, so its income is the starting Flux.
 */

interface Level {
  /** Ticks between looks at the structures. */
  think: number;
  /** Squads each structure may have queued at once. */
  queue: number;
}

export const ECONOMY_LEVELS: Record<Difficulty, Level> = {
  easy: { think: 60, queue: 1 },
  normal: { think: 20, queue: 2 },
  hard: { think: 10, queue: 3 },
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
  /** The cheapest structure kind that trains army units, or -1. */
  readonly armyKind: number;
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
): EconomyAi {
  const units = e.unitCost.length;
  const kinds = e.structHp.length;
  const army = new Uint8Array(units);
  for (let u = 0; u < units; u++) {
    army[u] = e.builder[u] === 0 && unarmed[u] === 0 ? 1 : 0;
  }
  let armyKind = -1;
  for (let k = 0; k < kinds; k++) {
    if (e.structAnchor[k] === 1) continue;
    let trainsArmy = false;
    for (let u = 0; u < units; u++) {
      if (army[u] === 1 && e.canBuild[u * kinds + k] === 1) trainsArmy = true;
    }
    if (
      trainsArmy &&
      (armyKind < 0 || (e.structCost[k] as number) < (e.structCost[armyKind] as number))
    ) {
      armyKind = k;
    }
  }
  return {
    player,
    level: ECONOMY_LEVELS[difficulty],
    trained: new Uint32Array(units),
    army,
    armyKind,
    homeX,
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

/** Makes sure an army structure exists or is on its way: builder first, then the structure. */
function ensureArmyStructure(w: World, sim: Sim, ai: EconomyAi, e: Economy): void {
  const player = ai.player;
  if (ai.armyKind < 0 || hasKind(w, player, ai.armyKind)) return;
  // Some structure that already trains army units counts (an anchor that does, for instance).
  const kinds = e.structHp.length;
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
    for (let u = 0; u < ai.army.length; u++) {
      if (ai.army[u] === 1 && e.canBuild[u * kinds + (w.structures.kind[i] as number)] === 1) {
        return;
      }
    }
  }
  const builder = findBuilder(w, e, player);
  if (builder < 0) {
    if (builderQueued(w, e, player)) return;
    for (let i = 0; i < alive.length; i++) {
      if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
      for (let u = 0; u < ai.army.length; u++) {
        if (e.builder[u] !== 1) continue;
        if (enqueueSquad(w, e, player, i, u) === TrainResult.Ok) return;
      }
    }
    return;
  }
  ai.one[0] = builder;
  for (const [dx, dz] of SITES) {
    if (
      build(
        w,
        e,
        sim,
        player,
        ai.one,
        0,
        1,
        ai.homeX + dx * 256,
        ai.homeZ + dz * 256,
        ai.armyKind,
        false,
      )
    ) {
      return;
    }
  }
}

function economySystem(w: World, sim: Sim, ai: EconomyAi, e: Economy): void {
  if (w.tick % ai.level.think !== 0) return;
  const player = ai.player;
  ensureArmyStructure(w, sim, ai, e);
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
