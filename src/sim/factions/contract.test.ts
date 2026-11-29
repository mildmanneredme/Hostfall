import { describe, expect, it } from 'vitest';
import { TEST_STRUCTURES, validateStructureDefs } from '../../data/structures';
import { TEST_UNITS } from '../../data/units';
import { Phase, createSim, simHash, stepSim } from '../core/tick';
import { createSquad } from '../core/world';
import {
  addWellspring,
  fluxOf,
  MatchResult,
  placeFinished,
  registerEconomy,
  NO_OWNER,
} from '../economy';
import {
  collectDefs,
  economyFor,
  seatPlayers,
  structureKind,
  unitType,
  type FactionModule,
} from './contract';

const M = 256;

/** A stub faction: the test units, the test structures, one system and a base around its seat. */
function stubFaction(id: string, ticks: { n: number }): FactionModule {
  const units = TEST_UNITS.slice(0, 2).map((u) => ({
    ...u,
    id: `${id}.${u.id.split('.')[1]}`,
    faction: id,
  }));
  const structures = TEST_STRUCTURES.map((s) => ({
    ...s,
    id: `${id}.${s.id.split('.')[1]}`,
    faction: id,
  }));
  return {
    id,
    units,
    structures,
    builders: [`${id}.guard`],
    systems: [{ name: 'tally', phase: Phase.FactionState, run: () => void ticks.n++ }],
    initPlayer(w, econ, player, x, z) {
      placeFinished(
        w,
        econ,
        player,
        structures.findIndex((s) => s.anchor),
        x,
        z,
      );
      createSquad(w, {
        owner: player,
        unitType: 0,
        count: 5,
        hp: 50,
        x: x + 6 * M,
        z,
        facing: 0,
        formation: 0,
        stance: 0,
      });
    },
  };
}

describe('faction contract', () => {
  it('merges data in module order and resolves ids to table indices', () => {
    const a = stubFaction('alpha', { n: 0 });
    const b = stubFaction('beta', { n: 0 });
    const defs = collectDefs([a, b]);
    expect(defs.units).toHaveLength(4);
    expect(structureKind(defs, 'beta.depot')).toBe(3);
    expect(unitType(defs, 'beta.guard')).toBe(2);
    expect(defs.builders).toEqual([0, 2]);
    expect(validateStructureDefs(defs.structures)).toEqual([]);
  });

  it('refuses a builder that is not one of the faction units', () => {
    const f = { ...stubFaction('alpha', { n: 0 }), builders: ['alpha.ghost'] };
    expect(() => collectDefs([f])).toThrow(/ghost/);
  });

  it('a stub faction plays a match through core, economy and win check with no core edits', () => {
    const ticks = { n: 0 };
    const stub = stubFaction('stub', ticks);
    const seats = [
      { module: stub, player: 0, x: 60 * M, z: 60 * M },
      { module: stub, player: 1, x: 340 * M, z: 340 * M },
    ];
    const sim = createSim({ seed: 1, mapX: 400 * M, mapZ: 400 * M });
    const { econ } = economyFor(seats);
    registerEconomy(sim, econ);
    seatPlayers(sim, econ, seats);
    addWellspring(sim.world, 64 * M, 60 * M);
    addWellspring(sim.world, 336 * M, 340 * M);
    for (let i = 0; i < 30; i++) stepSim(sim);

    // The module's system ran once per tick even though two seats share the module.
    expect(ticks.n).toBe(30);
    // Two bases, two armies, nothing decided, both wellsprings unclaimed (no depot yet).
    expect(sim.world.squadOrderLen).toBe(2);
    expect(econ.winner).toBe(MatchResult.Undecided);
    expect(sim.world.wellsprings.owner[0]).toBe(NO_OWNER);
    expect(fluxOf(econ, 0)).toBe(0);

    // Destroying player 1's anchor ends the match for player 0.
    const anchor = sim.world.structures.owner.findIndex(
      (o, i) => sim.world.structures.alive[i] === 1 && o === 1,
    );
    sim.world.structures.hp[anchor] = 1;
    sim.world.structures.alive[anchor] = 0;
    for (let i = 0; i < 5; i++) stepSim(sim);
    expect(econ.winner).toBe(0);
    expect(simHash(sim)).not.toBe(0);
  });

  it("a seat's isDefeated hook feeds the win check", () => {
    const stub = {
      ...stubFaction('stub', { n: 0 }),
      isDefeated: (_w: unknown, _e: unknown, p: number) => p === 1,
    };
    const seats = [
      { module: stub, player: 0, x: 60 * M, z: 60 * M },
      { module: stub, player: 1, x: 340 * M, z: 340 * M },
    ];
    const sim = createSim({ seed: 1, mapX: 400 * M, mapZ: 400 * M });
    const { econ } = economyFor(seats);
    registerEconomy(sim, econ);
    seatPlayers(sim, econ, seats);
    for (let i = 0; i < 5; i++) stepSim(sim);
    expect(econ.winner).toBe(0);
  });
});
