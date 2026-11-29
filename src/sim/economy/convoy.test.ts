import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../../data/maps';
import { CommandType } from '../commands';
import { createCombat, createUnitTable, registerCombat } from '../combat';
import { createSim, simHash, stepSim, submit, type Sim } from '../core/tick';
import { createSquad, destroySquad } from '../core/world';
import { compact } from '../factions/compact';
import { economyFor, seatPlayers } from '../factions/contract';
import { buildNavGrid } from '../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../nav/movement';
import {
  addWellspring,
  fluxOf,
  placeFinished,
  registerEconomy,
  structureKindOf,
  unitTypeOf,
} from './economy';
import { registerConvoys } from './convoy';
import { registerProduction } from './production';

const M = 256;

function rig() {
  const size = OPEN_FIELD.cells * OPEN_FIELD.cellM;
  const sim = createSim({ seed: 4, mapX: size * M, mapZ: size * M });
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
  registerProduction(sim, econ, mv);
  registerConvoys(sim, econ);
  seatPlayers(sim, econ, seats);
  const w = sim.world;
  econ.cpCap[0] = 200;
  econ.cpCap[1] = 200;
  // A Wellspring held by a Depot 60 m from the Bastion.
  const depot = placeFinished(w, econ, 0, structureKindOf(econ, 'compact.depot'), 100 * M, 60 * M);
  addWellspring(w, 104 * M, 60 * M);
  const convoyType = unitTypeOf(econ, 'compact.convoy');
  const spawn = (): number => {
    const id = createSquad(w, {
      owner: 0,
      unitType: convoyType,
      count: econ.unitSquad[convoyType] as number,
      hp: econ.unitHp[convoyType] as number,
      x: 40 * M,
      z: 66 * M,
      facing: 0,
      formation: 0,
      stance: 0,
    });
    placeSquad(w, mv, id);
    return id;
  };
  return { sim, econ, w, depot, spawn, convoyType };
}

const run = (sim: Sim, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(sim);
};

describe('unarmed units', () => {
  it('a Convoy next to an enemy never picks a target while the enemy does', () => {
    const { sim, econ, w, spawn } = rig();
    const id = spawn();
    const wardens = unitTypeOf(econ, 'compact.wardens');
    const foe = createSquad(w, {
      owner: 1,
      unitType: wardens,
      count: econ.unitSquad[wardens] as number,
      hp: econ.unitHp[wardens] as number,
      x: 40 * M,
      z: 72 * M,
      facing: 0,
      formation: 0,
      stance: 0,
    });
    expect(foe).toBeGreaterThanOrEqual(0);
    run(sim, 60);
    expect(w.squads.target[id]).toBe(0xffff);
    expect(w.squads.target[foe]).not.toBe(0xffff); // the warden squad does look for a fight
  });
});

describe('convoys', () => {
  it('Flux held by a Depot is not the player’s until a Convoy delivers it', () => {
    const { sim, econ, depot } = rig();
    const start = fluxOf(econ, 0);
    run(sim, 300);
    expect(fluxOf(econ, 0)).toBe(start); // nobody has delivered
    expect(econ.depotStock[depot]).toBeGreaterThan(0);
  });

  it('a Convoy drives out, loads, and delivers: nothing is created or lost on the way', () => {
    const { sim, econ, w, depot, spawn } = rig();
    spawn();
    const start = econ.flux[0] as number;
    run(sim, 1800);
    const delivered = (econ.flux[0] as number) - start;
    expect(delivered).toBeGreaterThan(0);
    // Everything emitted is delivered, still in the stock, or on a wagon.
    let cargo = 0;
    for (let k = 0; k < w.squadOrderLen; k++)
      cargo += econ.convCargo[w.squadOrder[k] as number] as number;
    const emitted = w.tick * econ.emitPerTick;
    expect(delivered + (econ.depotStock[depot] as number) + cargo).toBe(emitted);
  });

  it('killing the Convoy loses its cargo and stops the income', () => {
    const { sim, econ, w, spawn } = rig();
    const id = spawn();
    // Run until it is carrying.
    let guard = 0;
    while (econ.convPhase[id] !== 2 && guard++ < 1500) stepSim(sim);
    expect(econ.convPhase[id]).toBe(2);
    const cargo = econ.convCargo[id] as number;
    expect(cargo).toBeGreaterThan(0);
    const before = econ.flux[0] as number;
    destroySquad(w, id);
    run(sim, 1500);
    expect(econ.flux[0]).toBe(before); // no wagon, no income, and the cargo never arrived
    expect(econ.convCargo[id]).toBe(0);
  });

  it('Halt stops a Convoy and a second Halt sends it on again', () => {
    const { sim, econ, w, spawn } = rig();
    const id = spawn();
    run(sim, 100);
    expect(econ.convPhase[id]).toBe(1);
    submit(sim, {
      tick: w.tick + 2,
      playerId: 0,
      type: CommandType.Halt,
      squadIds: [id],
      x: 0,
      z: 0,
      arg: 0,
      flags: 0,
    });
    run(sim, 10);
    expect(econ.convHalt[id]).toBe(1);
    const x = w.squads.centreX[id];
    run(sim, 200);
    expect(Math.abs((w.squads.centreX[id] as number) - (x as number))).toBeLessThan(2 * M);
    submit(sim, {
      tick: w.tick + 2,
      playerId: 0,
      type: CommandType.Halt,
      squadIds: [id],
      x: 0,
      z: 0,
      arg: 0,
      flags: 0,
    });
    run(sim, 300);
    expect(econ.convHalt[id]).toBe(0);
    expect(w.squads.centreX[id]).toBeGreaterThan((x as number) + 3 * M);
  });

  const halt = (sim: Sim, id: number): void => {
    submit(sim, {
      tick: sim.world.tick + 2,
      playerId: 0,
      type: CommandType.Halt,
      squadIds: [id],
      x: 0,
      z: 0,
      arg: 0,
      flags: 0,
    });
  };

  it('a Convoy with any id resumes at once after a second Halt', () => {
    const { sim, econ, w, spawn } = rig();
    const wardens = unitTypeOf(econ, 'compact.wardens');
    for (let k = 0; k < 4; k++) {
      createSquad(w, {
        owner: 0,
        unitType: wardens,
        count: 4,
        hp: econ.unitHp[wardens] as number,
        x: 40 * M,
        z: 60 * M,
        facing: 0,
        formation: 0,
        stance: 0,
      });
    }
    const id = spawn();
    expect(id % 5).not.toBe(0);
    run(sim, 100);
    halt(sim, id);
    run(sim, 10);
    expect(econ.convHalt[id]).toBe(1);
    halt(sim, id);
    run(sim, 3);
    expect(econ.convHalt[id]).toBe(0);
    expect(w.squads.orderKind[id * 8 + (w.squads.orderHead[id] as number)]).toBe(CommandType.Move);
  });

  it('a halted Convoy releases its claim on the Depot', () => {
    const { sim, econ, w, depot, spawn } = rig();
    const a = spawn();
    run(sim, 100);
    expect(econ.depotCarrier[depot]).toBe(a);
    halt(sim, a);
    const b = spawn();
    run(sim, 20);
    expect(econ.convTarget[b]).toBe(depot);
    expect(econ.convPhase[b]).toBe(1);
    expect(w.squads.alive[b]).toBe(1);
  });

  it('players cannot order a Convoy anywhere but Halt', () => {
    const { sim, w, spawn } = rig();
    const id = spawn();
    submit(sim, {
      tick: w.tick + 2,
      playerId: 0,
      type: CommandType.Move,
      squadIds: [id],
      x: 10 * M,
      z: 10 * M,
      arg: 0,
      flags: 0,
    });
    const before = w.squads.orderLen[id];
    run(sim, 3);
    expect(w.squads.orderLen[id]).toBe(before);
  });

  it('the economy hash covers where each Convoy is headed', () => {
    const { sim, econ, spawn } = rig();
    const id = spawn();
    run(sim, 100);
    const h = simHash(sim);
    econ.convTarget[id] = (econ.convTarget[id] as number) + 1;
    expect(simHash(sim)).not.toBe(h);
  });

  it('an enemy cannot Halt my Convoy', () => {
    const { sim, econ, w, spawn } = rig();
    const id = spawn();
    submit(sim, {
      tick: w.tick + 2,
      playerId: 1,
      type: CommandType.Halt,
      squadIds: [id],
      x: 0,
      z: 0,
      arg: 0,
      flags: 0,
    });
    run(sim, 10);
    expect(econ.convHalt[id]).toBe(0);
  });

  it('is deterministic', () => {
    const h = (): number => {
      const { sim, spawn } = rig();
      spawn();
      run(sim, 900);
      return simHash(sim);
    };
    expect(h()).toBe(h());
  });
});
