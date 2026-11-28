import { TEST_UNITS } from '../../data/units';
import { createCombat, createUnitTable, registerCombat } from '../combat';
import { CommandType } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { createSquad, MAX_SQUADS, NONE } from '../core/world';
import { FORMATION_COUNT } from '../nav/formation';
import { buildHeightGrid } from '../nav/heights';
import { findOpenSpot, placeSquad, type Movement } from '../nav/movement';
import type { MapDef } from '../../data/maps';
import type { MarchInfo } from './march';

/**
 * The `battle` scenario (M5): two armies on the real combat sim. Each side is a block of squads
 * of the neutral test units (guards, rifles, bulwarks), spread across the map's west and east.
 * Player 0 commands the west army; every squad of player 1 with no orders left attack-moves to
 * the middle of the player's army, and targeting and damage do the rest. The match ends when one
 * side has no squads left (the host reports the winner). There is no economy yet: it exists to
 * show, measure and play combat.
 */

/** Test units used, by index into TEST_UNITS (guard, rifles, bulwark; the mortar waits for shells). */
const ROSTER = [0, 1, 0, 1, 3] as const;
const SPACING_M = 13;
/** The human side; the scripted side is the other one. */
const PLAYER = 0;
const REORDER_TICKS = 20;

export function setupBattle(
  sim: Sim,
  mv: Movement,
  map: MapDef,
  soldiers: number,
  mapSizeM: number,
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

  const aimX = new Int32Array(2);
  const aimZ = new Int32Array(2);
  let aimed = false;
  const sx = new Int32Array(2);
  const sz = new Int32Array(2);
  const n = new Int32Array(2);
  registerSystem(sim, 'battle-script', Phase.Orders, (world, tick) => {
    const q = world.squads;
    if (!aimed || tick % REORDER_TICKS === 1) {
      aimed = true;
      // Aim each side at the centroid of the other.
      sx.fill(0);
      sz.fill(0);
      n.fill(0);
      for (let k = 0; k < world.squadOrderLen; k++) {
        const id = world.squadOrder[k] as number;
        const o = (q.owner[id] as number) & 1;
        sx[o] = (sx[o] as number) + (q.centreX[id] as number);
        sz[o] = (sz[o] as number) + (q.centreZ[id] as number);
        n[o] = (n[o] as number) + 1;
      }
      for (let o = 0; o < 2; o++) {
        const other = 1 - o;
        const m = n[other] as number;
        aimX[o] = m > 0 ? Math.trunc((sx[other] as number) / m) : (mapSizeM * 256) >> 1;
        aimZ[o] = m > 0 ? Math.trunc((sz[other] as number) / m) : (mapSizeM * 256) >> 1;
      }
    }
    for (let k = 0; k < world.squadOrderLen; k++) {
      const id = world.squadOrder[k] as number;
      // Player 0 is the human's: only the other side's squads are scripted.
      if ((q.orderLen[id] as number) > 0 || q.owner[id] === PLAYER) continue;
      const o = (q.owner[id] as number) & 1;
      giveOrder(
        world,
        id,
        CommandType.AttackMove,
        aimX[o] as number,
        aimZ[o] as number,
        NONE,
        false,
      );
    }
  });
  return { squads: made, soldiers: count };
}
