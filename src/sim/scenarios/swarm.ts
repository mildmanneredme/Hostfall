import { CommandType } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { rngBelow } from '../core/rng';
import { Phase, registerSystem, type Sim } from '../core/tick';
import type { Movement } from '../nav/movement';
import { MARCH_SQUAD_SIZE, spawnGrid, type MarchInfo } from './march';

/**
 * The `swarm` scenario (M3-T6): the worst case for movement. Every squad of each side is
 * ordered to one shared point every WAVE_TICKS, so each wave builds big groups (flow fields,
 * goal spreading) and the two sides cross and meet (separation, narrowing at chokes). Targets
 * come from the sim's own RNG stream.
 */

/** Ticks between waves (30 s). */
export const WAVE_TICKS = 300;
const MARGIN_M = 60;

export function setupSwarm(sim: Sim, mv: Movement, soldiers: number, mapSizeM: number): MarchInfo {
  const made = spawnGrid(sim, mv, soldiers, mapSizeM);
  const span = Math.max(1, Math.floor(mapSizeM - 2 * MARGIN_M));
  const aim = new Int32Array(4); // x, z for each side
  registerSystem(sim, 'swarm-orders', Phase.Orders, (w, tick) => {
    if (tick % WAVE_TICKS !== 1) return;
    for (let side = 0; side < 2; side++) {
      aim[side * 2] = (MARGIN_M + rngBelow(w.rng, span)) * 256;
      aim[side * 2 + 1] = (MARGIN_M + rngBelow(w.rng, span)) * 256;
    }
    for (let n = 0; n < w.squadOrderLen; n++) {
      const id = w.squadOrder[n] as number;
      const side = (w.squads.owner[id] as number) & 1;
      const x = aim[side * 2] as number;
      const z = aim[side * 2 + 1] as number;
      giveOrder(w, id, CommandType.Move, x, z, 0xffff, false);
    }
  });
  return { squads: made, soldiers: made * MARCH_SQUAD_SIZE };
}
