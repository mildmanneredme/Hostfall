import type { MapDef } from '../../data/maps';
import {
  abilityKindOf,
  createCombat,
  createUnitTable,
  registerCombat,
  type Combat,
} from '../combat';
import {
  createEconomyAi,
  createSkirmishAi,
  registerEconomyAi,
  registerSkirmishAi,
  type Difficulty,
} from '../ai';
import type { Sim } from '../core/tick';
import type { ProductionCatalog } from '../protocol';
import {
  addWellspring,
  registerConvoys,
  registerEconomy,
  registerProduction,
  registerSiege,
  registerSupply,
  type Economy,
} from '../economy';
import { compact } from '../factions/compact';
import { economyFor, seatPlayers, type MatchDefs, type Seat } from '../factions/contract';
import { buildHeightGrid } from '../nav/heights';
import type { Movement } from '../nav/movement';

/**
 * The `sandbox` scenario (M7): two Halden Compact seats on the full game rules. Economy,
 * production, supply, convoys and morale are all live, there is no scripted opponent, and the
 * match ends on the economy's own win conditions. Both seats are meant to be commanded from one
 * device (the HUD chooses which player a command is for), so a mirror match is playable by two
 * humans, or by one trying things out.
 */

export interface SandboxInfo {
  readonly squads: number;
  readonly soldiers: number;
  readonly econ: Economy;
  readonly combat: Combat;
  readonly defs: MatchDefs;
  /** Sim unit type to the type id the snapshot carries (see `UnitDef.render.slot`). */
  readonly typeMap: Uint8Array;
  /** Each seat's start in metres, by player id. */
  readonly seatStarts: readonly { readonly x: number; readonly z: number }[];
}

/** Sim unit type to snapshot type, from each unit's render slot (its own index when it has none). */
export function snapshotTypeMap(defs: MatchDefs): Uint8Array {
  const out = new Uint8Array(defs.units.length);
  for (let i = 0; i < defs.units.length; i++) {
    out[i] = (defs.units[i] as { render: { slot?: number } }).render.slot ?? i;
  }
  return out;
}

/** `compact.muster` becomes `Muster`: the part after the last dot, capitalised. */
export function displayName(id: string): string {
  const s = id.slice(id.lastIndexOf('.') + 1);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The production panel's view of the match's units and structures (see `ProductionCatalog`). */
export function productionCatalog(defs: MatchDefs): ProductionCatalog {
  return {
    units: defs.units.map((u) => ({
      name: displayName(u.id),
      cost: u.cost,
      cp: u.commandPoints,
      abilities: [abilityKindOf(u.abilities[0]), abilityKindOf(u.abilities[1])],
    })),
    structures: defs.structures.map((s) => ({
      name: displayName(s.id),
      trains: defs.units.flatMap((u, type) => (u.builtAt.includes(s.id) ? [type] : [])),
    })),
  };
}

/** Command Points each player gets at least, whatever the tier, so a small match can still build. */
export const MIN_CP_CAP = 200;

/**
 * `soldierCap` is the match's soldier cap (the device tier, docs/01 section 7): each player gets an
 * equal share as Command Points (about one point per soldier).
 */
export function setupSandbox(
  sim: Sim,
  mv: Movement,
  map: MapDef,
  soldierCap: number,
  /** The seats the AI plays (each trains and fights through the same rules); none for two humans. */
  ais: readonly { readonly seat: number; readonly difficulty: Difficulty }[] = [],
): SandboxInfo {
  const q8 = (m: number): number => Math.round(m * 256);
  const starts = map.starts;
  const seats: Seat[] = [0, 1].map((player) => {
    const at = starts[player] ?? starts[0] ?? { x: 100, z: 100 };
    // The army starts on the side of the base that faces the enemy, from either corner.
    const dir: 1 | -1 = at.x > (map.cells * map.cellM) / 2 ? -1 : 1;
    return { module: compact, player, x: q8(at.x), z: q8(at.z), dir };
  });
  const { econ, defs } = economyFor(seats);
  const combat = createCombat(createUnitTable(defs.units), mv, buildHeightGrid(map));
  registerCombat(sim, combat);
  registerEconomy(sim, econ);
  registerProduction(sim, econ, mv);
  registerSupply(sim, econ, combat.halfRate, combat.unsupplied);
  registerConvoys(sim, econ);
  registerSiege(sim, econ, combat.units, combat);
  seatPlayers(sim, econ, seats);
  for (const seat of seats) {
    econ.cpCap[seat.player] = Math.max(MIN_CP_CAP, Math.floor(soldierCap / seats.length));
  }
  for (const p of map.wellsprings) addWellspring(sim.world, q8(p.x), q8(p.z));
  for (const ai of ais) {
    const seat = seats[ai.seat];
    if (seat) {
      const economyAi = createEconomyAi(
        seat.player,
        ai.difficulty,
        econ,
        combat.units.unarmed,
        seat.x,
        seat.z,
        seat.dir,
      );
      registerEconomyAi(sim, economyAi, econ);
      const fullSize = defs.units.map((u) => u.squadSize);
      // Idle squads gather in front of the AI's base and attack from there.
      registerSkirmishAi(
        sim,
        createSkirmishAi(
          seat.player,
          ai.difficulty,
          fullSize,
          seat.x,
          seat.z,
          0,
          true,
          economyAi.army,
        ),
      );
    }
  }
  const w = sim.world;
  return {
    squads: w.squadOrderLen,
    soldiers: w.soldierCount,
    econ,
    combat,
    defs,
    typeMap: snapshotTypeMap(defs),
    seatStarts: seats.map((s) => ({ x: s.x / 256, z: s.z / 256 })),
  };
}
