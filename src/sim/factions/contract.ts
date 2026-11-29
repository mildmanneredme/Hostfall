import type { StructureDef } from '../../data/structures';
import type { UnitDef } from '../../data/units';
import { registerSystem, type PhaseId, type Sim, type System } from '../core/tick';
import type { World } from '../core/world';
import { createEconomy, type Economy, type EconomyOptions } from '../economy';

/**
 * The faction plug-in contract (docs/03 section 6). The shared core knows nothing about any
 * specific faction: a faction is data (units, structures), its own systems and the two hooks
 * below. Adding one must not need edits under `sim/core`, `sim/nav` or `sim/combat` beyond
 * listing the module where a match is composed.
 *
 * Still to come with their milestones: faction-only commands (M7-T7) and the AI module (M8).
 */
export interface FactionSystem {
  readonly name: string;
  readonly phase: PhaseId;
  readonly run: System;
}

export interface FactionModule {
  readonly id: string;
  readonly units: readonly UnitDef[];
  readonly structures: readonly StructureDef[];
  /** Ids of the units that construct structures (Sappers, Weavers...). */
  readonly builders?: readonly string[];
  /** Economy, production and failure-state systems; registered once per module in a match. */
  readonly systems: readonly FactionSystem[];
  /** Creates the player's starting base and army around (x, z), Q8. */
  initPlayer(world: World, econ: Economy, player: number, x: number, z: number, dir?: 1 | -1): void;
  /** The faction's own failure state (docs/02), on top of losing every anchor. */
  isDefeated?(world: World, econ: Economy, player: number): boolean;
}

export interface Seat {
  readonly module: FactionModule;
  readonly player: number;
  /** Start position, Q8. */
  readonly x: number;
  readonly z: number;
  /** +1 when the enemy lies toward +x of the start, -1 toward -x (default +1). */
  readonly dir?: 1 | -1;
}

/** The unit and structure lists for a match, in the order every table is indexed by. */
export interface MatchDefs {
  readonly units: UnitDef[];
  readonly structures: StructureDef[];
  readonly builders: number[];
}

/** Merges the modules' data in module order, so every device builds identical tables. */
export function collectDefs(modules: readonly FactionModule[]): MatchDefs {
  const units: UnitDef[] = [];
  const structures: StructureDef[] = [];
  const builders: number[] = [];
  for (const m of modules) {
    const base = units.length;
    units.push(...m.units);
    structures.push(...m.structures);
    for (const id of m.builders ?? []) {
      const at = m.units.findIndex((u) => u.id === id);
      if (at < 0) throw new Error(`${m.id}: builder ${id} is not one of its units`);
      builders.push(base + at);
    }
  }
  return { units, structures, builders };
}

/** Index of a structure definition in the merged list, or -1. */
export const structureKind = (defs: MatchDefs, id: string): number =>
  defs.structures.findIndex((s) => s.id === id);

/** Index of a unit definition in the merged list, or -1. */
export const unitType = (defs: MatchDefs, id: string): number =>
  defs.units.findIndex((u) => u.id === id);

export function economyFor(
  seats: readonly Seat[],
  extra: Pick<EconomyOptions, 'emitPerTick'> = {},
): { econ: Economy; defs: MatchDefs } {
  const modules = [...new Set(seats.map((s) => s.module))];
  const defs = collectDefs(modules);
  const econ = createEconomy({ players: seats.length, ...defs, ...extra });
  return { econ, defs };
}

/**
 * Registers each distinct module's systems once, hooks each seat's failure rule, and builds the
 * starting positions. Call after the economy and combat systems are registered.
 */
export function seatPlayers(sim: Sim, econ: Economy, seats: readonly Seat[]): void {
  const done = new Set<FactionModule>();
  for (const seat of seats) {
    const m = seat.module;
    if (!done.has(m)) {
      done.add(m);
      for (const s of m.systems) registerFactionSystem(sim, m, s);
    }
    econ.defeatRule[seat.player] = m.isDefeated ? (w, e, p) => m.isDefeated!(w, e, p) : null;
    m.initPlayer(sim.world, econ, seat.player, seat.x, seat.z, seat.dir ?? 1);
  }
}

function registerFactionSystem(sim: Sim, m: FactionModule, s: FactionSystem): void {
  registerSystem(sim, `${m.id}.${s.name}`, s.phase, s.run);
}
