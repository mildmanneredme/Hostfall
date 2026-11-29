import { TEST_UNITS } from '../../data/units';
import { createSkirmishAi, registerSkirmishAi, type Difficulty } from '../ai';
import { createCombat, createUnitTable, registerCombat } from '../combat';
import type { Sim } from '../core/tick';
import { createSquad, MAX_SQUADS } from '../core/world';
import { FORMATION_COUNT } from '../nav/formation';
import { buildHeightGrid } from '../nav/heights';
import { findOpenSpot, placeSquad, type Movement } from '../nav/movement';
import type { MapDef } from '../../data/maps';
import type { MarchInfo } from './march';

/**
 * The `battle` scenario (M5): two armies on the real combat sim. Each side is a block of squads
 * of the neutral test units (guards, rifles, bulwarks), spread across the map's west and east.
 * Player 0 commands the west army; player 1 is the skirmish AI (`sim/ai`), and targeting and
 * damage do the rest. The match ends when one side has no squads left (the host reports the
 * winner). There is no economy yet: it exists to show, measure and play combat.
 */

/** Test units used, by index into TEST_UNITS (guard, rifles, bulwark; the mortar waits for shells). */
const ROSTER = [0, 1, 0, 1, 3] as const;
const SPACING_M = 13;
/** The human side; the scripted side is the other one. */
const PLAYER = 0;

export function setupBattle(
  sim: Sim,
  mv: Movement,
  map: MapDef,
  soldiers: number,
  mapSizeM: number,
  difficulty: Difficulty = 'normal',
): MarchInfo {
  const w = sim.world;
  const table = createUnitTable(TEST_UNITS);
  const combat = createCombat(table, mv, buildHeightGrid(map));
  registerCombat(sim, combat);

  // Squads per side, to reach about `soldiers` in total.
  let total = 0;
  const kinds: number[] = [];
  for (let i = 0; total < soldiers && kinds.length < MAX_SQUADS - 2; i++) {
    const kind = ROSTER[i % ROSTER.length] as number;
    kinds.push(kind);
    total += (TEST_UNITS[kind] as (typeof TEST_UNITS)[number]).squadSize;
  }
  const perSide = Math.ceil(kinds.length / 2);
  const rows = Math.max(1, Math.round(Math.sqrt(perSide * 0.6)));
  const cols = Math.max(1, Math.ceil(perSide / rows));
  const spot = new Int32Array(2);
  let made = 0;
  let count = 0;
  for (let side = 0; side < 2; side++) {
    // Each army fills a block centred a quarter of the way in from its edge, facing the other.
    const cx = (side === 0 ? 0.3 : 0.7) * mapSizeM;
    const cz = 0.5 * mapSizeM;
    for (let i = 0; i < perSide; i++) {
      const kind = kinds[side * perSide + i];
      if (kind === undefined) break;
      const def = TEST_UNITS[kind] as (typeof TEST_UNITS)[number];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = (cx + (col - (cols - 1) / 2) * SPACING_M * (side === 0 ? 1 : -1)) * 256;
      const z = (cz + (row - (rows - 1) / 2) * SPACING_M) * 256;
      if (!findOpenSpot(mv, Math.round(x), Math.round(z), spot)) continue;
      const id = createSquad(w, {
        count: def.squadSize,
        owner: side,
        unitType: kind,
        hp: def.hp,
        x: spot[0] as number,
        z: spot[1] as number,
        // Facing: 0 is north (-z), a quarter turn is east. West army faces east, east faces west.
        facing: side === 0 ? 16_384 : 49_152,
        formation: i % FORMATION_COUNT === 4 ? 0 : i % 4,
        stance: 0,
      });
      if (id < 0) break;
      placeSquad(w, mv, id);
      made++;
      count += def.squadSize;
    }
  }

  // The other side is the AI's: it fights through the same orders a human gives.
  const fullSize = new Uint16Array(TEST_UNITS.length);
  for (let i = 0; i < TEST_UNITS.length; i++)
    fullSize[i] = (TEST_UNITS[i] as { squadSize: number }).squadSize;
  const ai = createSkirmishAi(
    1 - PLAYER,
    difficulty,
    fullSize,
    Math.round(0.9 * mapSizeM * 256),
    Math.round(0.5 * mapSizeM * 256),
  );
  registerSkirmishAi(sim, ai);
  return { squads: made, soldiers: count };
}
