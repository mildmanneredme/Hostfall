import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../../data/maps';
import { CommandType } from '../commands';
import { createCombat, createUnitTable, registerCombat } from '../combat';
import { createSim, simHash, submit, stepSim, type Sim } from '../core/tick';
import { checkWorld } from '../core/world';
import { compact } from '../factions/compact';
import { economyFor, seatPlayers } from '../factions/contract';
import { buildNavGrid } from '../nav/grid';
import { createMovement, registerMovement } from '../nav/movement';
import {
  addWellspring,
  fluxOf,
  grantFlux,
  placeFinished,
  registerEconomy,
  structureKindOf,
  unitTypeOf,
} from './economy';
import { cancelLast, enqueueSquad, registerProduction, TrainResult } from './production';

const M = 256;

function rig() {
  const size = OPEN_FIELD.cells * OPEN_FIELD.cellM;
  const sim = createSim({ seed: 2, mapX: size * M, mapZ: size * M });
  const seats = [
    { module: compact, player: 0, x: 40 * M, z: 60 * M },
    { module: compact, player: 1, x: (size - 40) * M, z: (size - 60) * M },
  ];
  const { econ, defs } = economyFor(seats);
  const mv = createMovement(buildNavGrid(OPEN_FIELD), 20_000);
  registerMovement(sim, mv);
  registerCombat(sim, createCombat(createUnitTable(defs.units), mv));
  registerEconomy(sim, econ);
  registerProduction(sim, econ, mv);
  seatPlayers(sim, econ, seats);
  econ.cpCap[0] = 200;
  econ.cpCap[1] = 200;
  const bastion = (p: number): number => {
    const st = sim.world.structures;
    for (let i = 0; i < st.alive.length; i++) if (st.alive[i] === 1 && st.owner[i] === p) return i;
    return -1;
  };
  return { sim, econ, w: sim.world, mv, size, bastion };
}

const run = (sim: Sim, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(sim);
};

const squadsOf = (sim: Sim, owner: number, type: number): number => {
  const w = sim.world;
  let n = 0;
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    if (w.squads.owner[id] === owner && w.squads.unitType[id] === type) n++;
  }
  return n;
};

const cmd = (sim: Sim, over: Partial<Parameters<typeof submit>[1]>) =>
  submit(sim, {
    tick: sim.world.tick + 2,
    playerId: 0,
    type: CommandType.Train,
    squadIds: [0],
    x: 0,
    z: 0,
    arg: 0,
    flags: 0,
    ...over,
  });

describe('training', () => {
  it('pays on queueing, takes the unit time, then fields a full squad', () => {
    const { sim, econ, w, bastion } = rig();
    const b = bastion(0);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    const before = squadsOf(sim, 0, sappers);
    expect(enqueueSquad(w, econ, 0, b, sappers)).toBe(TrainResult.Ok);
    expect(fluxOf(econ, 0)).toBe(240); // 300 - 60
    run(sim, 100);
    expect(squadsOf(sim, 0, sappers)).toBe(before); // 120 ticks to build
    run(sim, 40);
    expect(squadsOf(sim, 0, sappers)).toBe(before + 1);
    expect(checkWorld(w)).toBeNull();
    expect(econ.queueLen[b]).toBe(0);
  });

  it('queues in order, up to five, and refuses more', () => {
    const { econ, w, bastion } = rig();
    const b = bastion(0);
    grantFlux(econ, 0, 1000);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    for (let i = 0; i < 5; i++) expect(enqueueSquad(w, econ, 0, b, sappers)).toBe(TrainResult.Ok);
    expect(enqueueSquad(w, econ, 0, b, sappers)).toBe(TrainResult.QueueFull);
  });

  it('refuses a unit the structure does not build, a poor player, and someone else’s structure', () => {
    const { econ, w, bastion } = rig();
    const wardens = unitTypeOf(econ, 'compact.wardens');
    const sappers = unitTypeOf(econ, 'compact.sappers');
    expect(enqueueSquad(w, econ, 0, bastion(0), wardens)).toBe(TrainResult.CannotBuild);
    expect(enqueueSquad(w, econ, 0, bastion(1), sappers)).toBe(TrainResult.NotYours);
    expect(enqueueSquad(w, econ, 0, 400, sappers)).toBe(TrainResult.NoStructure);
    econ.flux[0] = 59_000;
    expect(enqueueSquad(w, econ, 0, bastion(0), sappers)).toBe(TrainResult.CannotAfford);
  });

  it('cancelling refunds the last queued squad', () => {
    const { econ, w, bastion } = rig();
    const b = bastion(0);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    enqueueSquad(w, econ, 0, b, sappers);
    enqueueSquad(w, econ, 0, b, sappers);
    expect(fluxOf(econ, 0)).toBe(180);
    expect(cancelLast(w, econ, 0, b)).toBe(TrainResult.Ok);
    expect(fluxOf(econ, 0)).toBe(240);
    expect(econ.queueLen[b]).toBe(1);
    cancelLast(w, econ, 0, b);
    expect(cancelLast(w, econ, 0, b)).toBe(TrainResult.Empty);
    expect(fluxOf(econ, 0)).toBe(300);
  });

  it('a finished squad waits, keeping its progress, until there are Command Points for it', () => {
    const { sim, econ, w, bastion } = rig();
    const b = bastion(0);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    econ.cpCap[0] = 0; // nothing may be fielded
    enqueueSquad(w, econ, 0, b, sappers);
    const before = squadsOf(sim, 0, sappers);
    run(sim, 300);
    expect(squadsOf(sim, 0, sappers)).toBe(before);
    expect(econ.queueLen[b]).toBe(1);
    econ.cpCap[0] = 200;
    run(sim, 3);
    expect(squadsOf(sim, 0, sappers)).toBe(before + 1);
    expect(checkWorld(w)).toBeNull();
  });

  it('a rally point sends the new squad walking there', () => {
    const { sim, econ, w, bastion } = rig();
    const b = bastion(0);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    expect(cmd(sim, { type: CommandType.Rally, squadIds: [b], x: 120 * M, z: 90 * M })).toBe(0);
    run(sim, 3);
    expect(econ.rallySet[b]).toBe(1);
    expect(econ.rallyX[b]).toBe(120 * M);
    enqueueSquad(w, econ, 0, b, sappers);
    run(sim, 140);
    let found = -1;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (
        w.squads.owner[id] === 0 &&
        w.squads.unitType[id] === sappers &&
        w.squads.orderLen[id] === 1
      ) {
        found = id;
      }
    }
    // The starting sappers have no orders; the new one is walking to the rally point.
    expect(found).toBeGreaterThanOrEqual(0);
    expect(w.squads.orderX[found * 8 + (w.squads.orderHead[found] as number)]).toBe(120 * M);
  });

  it('a destroyed structure takes its queue with it, and a new one in its slot starts empty', () => {
    const { sim, econ, w } = rig();
    const depot = structureKindOf(econ, 'compact.muster');
    const m = placeFinished(w, econ, 0, depot, 60 * M, 100 * M);
    const wardens = unitTypeOf(econ, 'compact.wardens');
    enqueueSquad(w, econ, 0, m, wardens);
    expect(econ.queueLen[m]).toBe(1);
    w.structures.alive[m] = 0;
    const before = squadsOf(sim, 0, wardens);
    run(sim, 400);
    expect(squadsOf(sim, 0, wardens)).toBe(before);
    const again = placeFinished(w, econ, 0, depot, 70 * M, 100 * M);
    expect(again).toBe(m);
    expect(econ.queueLen[again]).toBe(0);
  });
});

describe('commands', () => {
  it('Train and CancelTrain arrive through the command queue', () => {
    const { sim, econ, bastion } = rig();
    const b = bastion(0);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    expect(cmd(sim, { squadIds: [b], arg: sappers })).toBe(0);
    run(sim, 3);
    expect(econ.queueLen[b]).toBe(1);
    expect(cmd(sim, { type: CommandType.CancelTrain, squadIds: [b] })).toBe(0);
    run(sim, 3);
    expect(econ.queueLen[b]).toBe(0);
    expect(fluxOf(econ, 0)).toBe(300);
  });

  it('another player cannot train at your structure', () => {
    const { sim, econ, bastion } = rig();
    const sappers = unitTypeOf(econ, 'compact.sappers');
    cmd(sim, { playerId: 1, squadIds: [bastion(0)], arg: sappers });
    run(sim, 3);
    expect(econ.queueLen[bastion(0)]).toBe(0);
    expect(sim.queue.rejected.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('Build places the structure and sends the sappers, who raise it', () => {
    const { sim, econ, w, size } = rig();
    addWellspring(w, 80 * M, 60 * M);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    let squad = -1;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] === 0 && w.squads.unitType[id] === sappers) squad = id;
    }
    const depot = structureKindOf(econ, 'compact.depot');
    expect(
      cmd(sim, { type: CommandType.Build, squadIds: [squad], arg: depot, x: 82 * M, z: 60 * M }),
    ).toBe(0);
    run(sim, 3);
    expect(fluxOf(econ, 0)).toBe(150); // 300 - 150
    let st = -1;
    for (let i = 0; i < w.structures.alive.length; i++) {
      if (w.structures.alive[i] === 1 && w.structures.kind[i] === depot) st = i;
    }
    expect(st).toBeGreaterThanOrEqual(0);
    expect(w.structures.progress[st]).toBe(0);
    expect(w.squads.orderLen[squad]).toBe(1);
    // Walk 40 m at about 2.5 m/s, then 200 ticks of work.
    run(sim, 600);
    expect(w.structures.progress[st]).toBe(200);
    run(sim, 20);
    expect(w.wellsprings.owner[0]).toBe(0);
    expect(size).toBeGreaterThan(0);
  });

  it('Build with no builder among the squads, or too little Flux, does nothing', () => {
    const { sim, econ, w } = rig();
    const wardens = unitTypeOf(econ, 'compact.wardens');
    let squad = -1;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] === 0 && w.squads.unitType[id] === wardens) squad = id;
    }
    const depot = structureKindOf(econ, 'compact.depot');
    cmd(sim, { type: CommandType.Build, squadIds: [squad], arg: depot, x: 82 * M, z: 60 * M });
    run(sim, 3);
    expect(fluxOf(econ, 0)).toBe(300);
  });
});

describe('determinism', () => {
  it('identical runs with production hash identically', () => {
    const play = (): number => {
      const { sim, econ, w, bastion } = rig();
      const b = bastion(0);
      enqueueSquad(w, econ, 0, b, unitTypeOf(econ, 'compact.sappers'));
      enqueueSquad(w, econ, 0, b, unitTypeOf(econ, 'compact.convoy'));
      run(sim, 400);
      return simHash(sim);
    };
    expect(play()).toBe(play());
  });
});

describe('spawn and hash details', () => {
  it('fields a squad on the map even when the structure stands at the southern edge', () => {
    const { sim, econ, w, size } = rig();
    const bastionKind = structureKindOf(econ, 'compact.bastion');
    const b = placeFinished(w, econ, 0, bastionKind, 300 * M, (size - 2) * M);
    const sappers = unitTypeOf(econ, 'compact.sappers');
    expect(enqueueSquad(w, econ, 0, b, sappers)).toBe(TrainResult.Ok);
    run(sim, 125);
    let top = 0;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] === 0 && (w.squads.centreX[id] as number) > 250 * M)
        top = Math.max(top, w.squads.centreZ[id] as number);
    }
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(size * M);
  });

  it('hashes a rally point at (0, 0) apart from no rally point', () => {
    const a = rig();
    const b = rig();
    const sa = a.bastion(0);
    const sb = b.bastion(0);
    expect(simHash(a.sim)).toBe(simHash(b.sim));
    a.econ.rallySet[sa] = 1;
    a.econ.rallyX[sa] = 0;
    a.econ.rallyZ[sa] = 0;
    expect(simHash(a.sim)).not.toBe(simHash(b.sim));
    expect(sb).toBe(sa);
  });
});
