import { mix } from '../core/hash';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { type World } from '../core/world';
import { QUEUE_LEN, TrainResult, enqueueSquad, isComplete, type Economy } from '../economy';
import type { Difficulty } from './skirmishAi';

/**
 * The AI's economy (M8-T2, first cut). It spends Flux the way a human does: through the same
 * `enqueueSquad` a Train command uses, never faster and with no hidden income. Every `think`
 * ticks it looks at each of its finished structures; one with room in its queue trains the unit
 * type the AI has the least of, if the player can afford it and the squad fits under the Command
 * Point cap (counting what is already queued, so Flux is never locked up in a stalled queue).
 *
 * It does not build structures or claim Wellsprings yet: it grows its army from the structures
 * it starts with.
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

export interface EconomyAi {
  readonly player: number;
  readonly level: Level;
  /** Squads trained so far, by unit type: the composition counter. */
  readonly trained: Uint32Array;
}

export function createEconomyAi(player: number, difficulty: Difficulty, e: Economy): EconomyAi {
  return {
    player,
    level: ECONOMY_LEVELS[difficulty],
    trained: new Uint32Array(e.unitCost.length),
  };
}

/** Registers the economy AI in the Ai phase and joins its state to the sim hash. */
export function registerEconomyAi(sim: Sim, ai: EconomyAi, e: Economy): void {
  registerSystem(sim, `ai-economy-${ai.player}`, Phase.Ai, (w) => economySystem(w, ai, e));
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

function economySystem(w: World, ai: EconomyAi, e: Economy): void {
  if (w.tick % ai.level.think !== 0) return;
  const player = ai.player;
  const kinds = e.structHp.length;
  const units = e.unitCost.length;
  let reserved = (e.cpUsed[player] as number) + queuedCp(w, e, player);
  const alive = w.structures.alive;
  for (let i = 0; i < alive.length; i++) {
    if (alive[i] === 0 || w.structures.owner[i] !== player) continue;
    if ((e.queueLen[i] as number) >= ai.level.queue || !isComplete(w, e, i)) continue;
    // The buildable type this AI has trained least of; ties go to the lower type.
    let pick = -1;
    for (let u = 0; u < units; u++) {
      if (e.builder[u] === 1) continue; // builders are not army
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
