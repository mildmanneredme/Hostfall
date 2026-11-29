import { describe, expect, it } from 'vitest';
import { COMPACT_ABILITIES, COMPACT_STRUCTURES, COMPACT_UNITS } from '../../../data/compact';
import { OPEN_FIELD } from '../../../data/maps';
import { validateStructureDefs } from '../../../data/structures';
import { validateUnitDefs } from '../../../data/units';
import { createUnitTable, createCombat, registerCombat } from '../../combat';
import { checkWorld, createSquad } from '../../core/world';
import { createSim, simHash, stepSim } from '../../core/tick';
import { addWellspring, MatchResult, registerEconomy, unitTypeOf } from '../../economy';
import { buildNavGrid } from '../../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../../nav/movement';
import { economyFor, seatPlayers } from '../contract';
import { compact } from './compact';

const M = 256;

describe('Compact data', () => {
  it('passes the unit and structure validators, with every ability resolving', () => {
    expect(validateUnitDefs(COMPACT_UNITS, COMPACT_ABILITIES)).toEqual([]);
    expect(validateStructureDefs(COMPACT_STRUCTURES)).toEqual([]);
  });

  it('has every unit and structure the faction doc lists', () => {
    expect(COMPACT_UNITS.map((u) => u.id.split('.')[1])).toEqual([
      'wardens',
      'fusiliers',
      'outriders',
      'sappers',
      'battery',
      'bulwark',
      'ensign',
      'convoy',
    ]);
    expect(COMPACT_STRUCTURES.map((s) => s.id.split('.')[1])).toEqual([
      'bastion',
      'muster',
      'stables',
      'foundry',
      'depot',
      'watchtower',
      'mast',
    ]);
    // The Bastion is the only anchor; the Depot is the only thing that claims a Wellspring.
    expect(COMPACT_STRUCTURES.filter((s) => s.anchor).map((s) => s.id)).toEqual([
      'compact.bastion',
    ]);
    expect(COMPACT_STRUCTURES.filter((s) => s.captures).map((s) => s.id)).toEqual([
      'compact.depot',
    ]);
  });

  it('every unit is built somewhere, at a structure that exists', () => {
    const ids = new Set(COMPACT_STRUCTURES.map((x) => x.id));
    for (const u of COMPACT_UNITS) {
      expect(u.builtAt.length, u.id).toBeGreaterThan(0);
      for (const at of u.builtAt) expect(ids.has(at), `${u.id} at ${at}`).toBe(true);
    }
  });

  it('the roster matches the doc: squad sizes, damage and armour classes', () => {
    const by = (n: string) => COMPACT_UNITS.find((u) => u.id === `compact.${n}`)!;
    expect(by('wardens').squadSize).toBe(20);
    expect(by('fusiliers').squadSize).toBe(24);
    expect(by('outriders').squadSize).toBe(12);
    expect(by('sappers').squadSize).toBe(8);
    expect(by('battery').squadSize).toBe(4);
    expect(by('battery').weapon.kind).toBe('artillery');
    expect(by('bulwark').squadSize).toBe(2);
    expect(by('bulwark').armour).toBe('massive');
    expect(by('wardens').armour).toBe('plated');
  });
});

describe('Compact in a match', () => {
  const build = () => {
    const sim = createSim({ seed: 3, mapX: 384 * M, mapZ: 384 * M });
    const seats = [
      { module: compact, player: 0, x: 60 * M, z: 192 * M },
      { module: compact, player: 1, x: 320 * M, z: 192 * M },
    ];
    const { econ, defs } = economyFor(seats);
    const mv = createMovement(buildNavGrid(OPEN_FIELD), 20_000);
    registerMovement(sim, mv);
    registerCombat(sim, createCombat(createUnitTable(defs.units), mv));
    registerEconomy(sim, econ);
    seatPlayers(sim, econ, seats);
    return { sim, econ, defs, mv };
  };

  it('seats two players with a Bastion, a starting army and Flux each', () => {
    const { sim, econ } = build();
    const w = sim.world;
    expect(w.squadOrderLen).toBe(10);
    let bastions = 0;
    for (let i = 0; i < w.structures.alive.length; i++) if (w.structures.alive[i] === 1) bastions++;
    expect(bastions).toBe(2);
    expect(econ.flux[0]).toBe(300_000);
    expect(econ.flux[1]).toBe(300_000);
    expect(checkWorld(w)).toBeNull();
  });

  it('every unit type spawns and can be placed on the field', () => {
    const { sim, econ, mv } = build();
    for (const u of COMPACT_UNITS) {
      const id = createSquad(sim.world, {
        owner: 0,
        unitType: unitTypeOf(econ, u.id),
        count: u.squadSize,
        hp: u.hp,
        x: 100 * M,
        z: 100 * M,
        facing: 0,
        formation: 0,
        stance: 0,
      });
      expect(id).toBeGreaterThanOrEqual(0);
      placeSquad(sim.world, mv, id);
    }
    for (let i = 0; i < 20; i++) stepSim(sim);
    expect(checkWorld(sim.world)).toBeNull();
  });

  it('plays on deterministically, Flux-free until a Depot claims a Wellspring', () => {
    const play = () => {
      const { sim, econ } = build();
      addWellspring(sim.world, 190 * M, 192 * M);
      for (let i = 0; i < 100; i++) stepSim(sim);
      expect(econ.winner).toBe(MatchResult.Undecided);
      expect(econ.flux[0]).toBe(300_000);
      return simHash(sim);
    };
    expect(play()).toBe(play());
  });
});
