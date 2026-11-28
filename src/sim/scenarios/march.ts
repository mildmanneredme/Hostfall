import { CommandType } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { clamp } from '../core/fixed';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { createSquad } from '../core/world';
import { FORMATION_COUNT } from '../nav/formation';
import { findOpenSpot, placeSquad, type Movement } from '../nav/movement';

/**
 * The `march` scenario: squads of 100 spread over the map, each shuttling between where it
 * stands and the mirrored point on the far side, one individual order at a time. Exercises
 * the worker, pathing, movement and the snapshot path with no game rules.
 */

export const MARCH_SQUAD_SIZE = 100;
export const MAX_MARCH_SQUADS = 163;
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

/**
 * Creates up to `requested / 100` squads in a grid over the map (moved to open ground), each
 * placed on its formation slots. Shared by `march`, `swarm` and `stress`.
 */
export function spawnGrid(sim: Sim, mv: Movement, requested: number, mapSizeM: number): number {
  const wanted = clamp(Math.round(requested / MARCH_SQUAD_SIZE), 0, MAX_MARCH_SQUADS);
  const w = sim.world;
  const cols = Math.max(1, Math.ceil(Math.sqrt(wanted)));
  const rows = Math.max(1, Math.ceil(wanted / cols));
  const span = (mapSizeM - 2 * MARGIN_M) * 256;
  const spot = new Int32Array(2);
  let made = 0;
  for (let i = 0; i < wanted; i++) {
    const col = i % cols;
    const row = (i / cols) | 0;
    const x = MARGIN_M * 256 + ((((2 * col + 1) * span) / (2 * cols)) | 0);
    const z = MARGIN_M * 256 + ((((2 * row + 1) * span) / (2 * rows)) | 0);
    if (!findOpenSpot(mv, x, z, spot)) continue;
    const id = createSquad(w, {
      count: MARCH_SQUAD_SIZE,
      owner: i & 1,
      unitType: i % UNIT_TYPES,
      hp: 100,
      x: spot[0] as number,
      z: spot[1] as number,
      facing: 0,
      formation: i % FORMATION_COUNT,
      stance: 0,
    });
    if (id < 0) break;
    placeSquad(w, mv, id);
    made++;
  }
  return made;
}

/** Builds the scenario in `sim` (whose movement systems are already registered). */
export function setupMarch(sim: Sim, mv: Movement, soldiers: number, mapSizeM: number): MarchInfo {
  const made = spawnGrid(sim, mv, soldiers, mapSizeM);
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
  return { squads: made, soldiers: made * MARCH_SQUAD_SIZE };
}
