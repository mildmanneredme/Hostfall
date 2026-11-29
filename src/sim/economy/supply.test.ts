import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../../data/maps';
import { createCombat, createUnitTable, registerCombat } from '../combat';
import { createSim, simHash, stepSim, type Sim } from '../core/tick';
import { checkWorld, killSoldier } from '../core/world';
import { compact } from '../factions/compact';
import { economyFor, seatPlayers } from '../factions/contract';
import { buildNavGrid } from '../nav/grid';
import { createMovement, registerMovement } from '../nav/movement';
import {
  AMMO_TICKS,
  damageStructure,
  fluxOf,
  grantFlux,
  placeFinished,
  registerEconomy,
  structureKindOf,
} from './economy';
import { linkedCount, registerSupply, SUPPLY_REFRESH } from './supply';

const M = 256;

function rig() {
  const size = OPEN_FIELD.cells * OPEN_FIELD.cellM;
  const sim = createSim({ seed: 3, mapX: size * M, mapZ: size * M });
  const seats = [
    { module: compact, player: 0, x: 40 * M, z: 60 * M },
    { module: compact, player: 1, x: (size - 40) * M, z: (size - 60) * M },
  ];
  const { econ, defs } = economyFor(seats);
  const mv = createMovement(buildNavGrid(OPEN_FIELD), 20_000);
  registerMovement(sim, mv);
  const combat = createCombat(createUnitTable(defs.units), mv);
  registerCombat(sim, combat);
  registerEconomy(sim, econ);
  registerSupply(sim, econ, combat.halfRate, combat.unsupplied);
  seatPlayers(sim, econ, seats);
  econ.cpCap[0] = 200;
  econ.cpCap[1] = 200;
  const w = sim.world;
  const bastion = (p: number): number => {
    for (let i = 0; i < w.structures.alive.length; i++)
      if (w.structures.alive[i] === 1 && w.structures.owner[i] === p) return i;
    return -1;
  };
  const squadOf = (p: number): number => {
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] === p) return id;
    }
    return -1;
  };
  return { sim, econ, combat, w, bastion, squadOf };
}

const run = (sim: Sim, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(sim);
};

describe('supply links', () => {
  it('chains structures by overlapping radii and drops the far end when the middle is cut', () => {
    const { sim, econ, w } = rig();
    const depot = structureKindOf(econ, 'compact.depot');
    const near = placeFinished(w, econ, 0, depot, 100 * M, 60 * M); // 60 m from the Bastion
    const far = placeFinished(w, econ, 0, depot, 160 * M, 60 * M); // 60 m from the first depot
    run(sim, SUPPLY_REFRESH);
    expect(econ.linked[near]).toBe(1);
    expect(econ.linked[far]).toBe(1);
    const before = linkedCount(econ);
    damageStructure(w, near, 1_000_000);
    run(sim, SUPPLY_REFRESH);
    expect(econ.linked[far]).toBe(0);
    expect(linkedCount(econ)).toBeLessThan(before);
  });
});

describe('ammunition', () => {
  it('runs down once the anchor is lost, then halves the fire rate', () => {
    const { sim, econ, combat, w, bastion, squadOf } = rig();
    const id = squadOf(0);
    run(sim, SUPPLY_REFRESH);
    expect(econ.supplied[id]).toBe(1);
    expect(econ.ammo[id]).toBe(AMMO_TICKS);
    expect(combat.halfRate[id]).toBe(0);
    damageStructure(w, bastion(0), 1_000_000);
    run(sim, SUPPLY_REFRESH * 2);
    expect(econ.supplied[id]).toBe(0);
    expect(econ.ammo[id]).toBeLessThan(AMMO_TICKS);
    expect(combat.halfRate[id]).toBe(0);
    run(sim, AMMO_TICKS + SUPPLY_REFRESH);
    expect(econ.ammo[id]).toBe(0);
    expect(combat.halfRate[id]).toBe(1);
  });

  it('does not touch a player who never had a supply source', () => {
    const { sim, econ, combat, squadOf } = rig();
    const id = squadOf(0);
    econ.supplyOn[0] = 0;
    econ.linked.fill(0);
    // Without the Bastion's refresh the flag is simply recomputed; check a player-less squad id.
    run(sim, AMMO_TICKS + 50);
    expect(combat.halfRate[id]).toBe(0);
  });
});

describe('reinforcement', () => {
  it('refills a depleted squad in supply for Flux, up to its full size', () => {
    const { sim, econ, w, squadOf } = rig();
    const id = squadOf(0);
    grantFlux(econ, 0, 500);
    const full = w.squads.count[id] as number;
    // Kill three soldiers of that squad.
    const first = w.squads.first[id] as number;
    for (let k = 0; k < 3; k++) killSoldier(w, first);
    expect(w.squads.count[id]).toBe(full - 3);
    const flux = fluxOf(econ, 0);
    run(sim, 20 * 4);
    expect(w.squads.count[id]).toBe(full);
    expect(fluxOf(econ, 0)).toBeLessThan(flux + 40); // paid for three, earned a little
    expect(checkWorld(w)).toBeNull();
  });
});

describe('reinforcement and the Command Point cap', () => {
  it('does not reinforce past the cap', () => {
    const { sim, econ, w, squadOf } = rig();
    const id = squadOf(0);
    grantFlux(econ, 0, 500);
    const first = w.squads.first[id] as number;
    for (let k = 0; k < 3; k++) killSoldier(w, first);
    run(sim, 1); // the economy pass recomputes cpUsed
    econ.cpCap[0] = econ.cpUsed[0] as number; // exactly full
    run(sim, 20 * 4);
    expect(econ.cpUsed[0]).toBeLessThanOrEqual(econ.cpCap[0] as number);
  });
});

describe('determinism', () => {
  it('replays to the same hash', () => {
    const h = (): number => {
      const { sim, w, bastion } = rig();
      run(sim, 100);
      damageStructure(w, bastion(0), 1_000_000);
      run(sim, 500);
      return simHash(sim);
    };
    expect(h()).toBe(h());
  });
});
