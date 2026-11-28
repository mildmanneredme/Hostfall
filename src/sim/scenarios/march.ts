import { CommandType } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { createSquad } from '../core/world';
import { simpleMoveSystem } from '../nav/simpleMove';
import { clamp } from '../core/fixed';

/**
 * The `march` scenario (M2-T4): squads of 100 spread over the map, each shuttling between
 * its start and the mirrored point on the far side of the map. Exercises the worker, the
 * snapshot path and the move system with no game rules.
 */

export const MARCH_SQUAD_SIZE = 100;
const MAX_MARCH_SQUADS = 163;
const UNIT_TYPES = 4;
const MARGIN_M = 30;

export interface MarchInfo {
  readonly squads: number;
  readonly soldiers: number;
}

/** Soldiers the scenario will create for a request of `requested` (whole squads, capped). */
export function marchSoldiers(requested: number): number {
  return clamp(Math.round(requested / MARCH_SQUAD_SIZE), 0, MAX_MARCH_SQUADS) * MARCH_SQUAD_SIZE;
}

/** Builds the scenario in `sim` and registers its systems. `mapSizeM` is the map side in metres. */
export function setupMarch(sim: Sim, soldiers: number, mapSizeM: number): MarchInfo {
  const wanted = clamp(Math.round(soldiers / MARCH_SQUAD_SIZE), 0, MAX_MARCH_SQUADS);
  const w = sim.world;
  const cols = Math.max(1, Math.ceil(Math.sqrt(wanted)));
  const rows = Math.max(1, Math.ceil(wanted / cols));
  const span = (mapSizeM - 2 * MARGIN_M) * 256;
  let made = 0;
  for (let i = 0; i < wanted; i++) {
    const col = i % cols;
    const row = (i / cols) | 0;
    const x = MARGIN_M * 256 + ((((2 * col + 1) * span) / (2 * cols)) | 0);
    const z = MARGIN_M * 256 + ((((2 * row + 1) * span) / (2 * rows)) | 0);
    const id = createSquad(w, {
      count: MARCH_SQUAD_SIZE,
      owner: i & 1,
      unitType: i % UNIT_TYPES,
      hp: 100,
      x,
      z,
      facing: 0,
      formation: 0,
      stance: 0,
    });
    if (id < 0) break;
    made++;
  }
  const mapQ = mapSizeM * 256;
  // A squad with no orders left walks to the mirror of where it stands, so it shuttles.
  registerSystem(sim, 'march-script', Phase.Orders, (world) => {
    const q = world.squads;
    for (let n = 0; n < world.squadOrderLen; n++) {
      const id = world.squadOrder[n] as number;
      if ((q.orderLen[id] as number) > 0) continue;
      const x = q.centreX[id] as number;
      const z = q.centreZ[id] as number;
      giveOrder(world, id, CommandType.Move, mapQ - x, mapQ - z, 0xffff, false);
    }
  });
  registerSystem(sim, 'simple-move', Phase.Movement, simpleMoveSystem);
  return { squads: made, soldiers: made * MARCH_SQUAD_SIZE };
}
