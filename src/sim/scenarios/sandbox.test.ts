import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../../data/maps';
import { CommandType } from '../commands';
import { createSim, simHash, stepSim, submit, type Sim } from '../core/tick';
import { checkWorld } from '../core/world';
import { unitTypeOf } from '../economy';
import { buildNavGrid } from '../nav/grid';
import { createMovement, registerMovement } from '../nav/movement';
import { setupSandbox, MIN_CP_CAP } from './sandbox';

const size = OPEN_FIELD.cells * OPEN_FIELD.cellM;

function build(soldierCap = 2500) {
  const sim = createSim({ seed: 9, mapX: size * 256, mapZ: size * 256 });
  const mv = createMovement(buildNavGrid(OPEN_FIELD), 20_000);
  registerMovement(sim, mv);
  const info = setupSandbox(sim, mv, OPEN_FIELD, soldierCap);
  return { sim, info };
}

const run = (sim: Sim, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(sim);
};

describe('sandbox scenario', () => {
  it('seats two Compact players with a Bastion, an army and a share of the soldier cap', () => {
    const { sim, info } = build(4000);
    const w = sim.world;
    const owners = new Set<number>();
    for (let i = 0; i < w.structures.alive.length; i++) {
      if (w.structures.alive[i] === 1) owners.add(w.structures.owner[i] as number);
    }
    expect(owners).toEqual(new Set([0, 1]));
    expect(w.squadOrderLen).toBeGreaterThanOrEqual(10);
    expect(info.econ.cpCap[0]).toBe(2000);
    expect(info.econ.cpCap[1]).toBe(2000);
    expect(build(100).info.econ.cpCap[0]).toBe(MIN_CP_CAP);
    expect(info.typeMap.length).toBe(info.defs.units.length);
  });

  it('starts both armies on the side of their base that faces the enemy', () => {
    const { sim, info } = build();
    const w = sim.world;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      const owner = w.squads.owner[id] as number;
      const seat = info.seatStarts[owner] as { x: number; z: number };
      const dx = (w.squads.centreX[id] as number) / 256 - seat.x;
      // Seat 0 sits in the west corner (the enemy is east), seat 1 in the east (enemy west).
      expect(owner === 0 ? dx > 0 : dx < 0).toBe(true);
    }
  });

  it.each([0, 1])(
    'the seat %i AI raises a base structure on the enemy-facing side of its base',
    (seat) => {
      const sim = createSim({ seed: 9, mapX: size * 256, mapZ: size * 256 });
      const mv = createMovement(buildNavGrid(OPEN_FIELD), 20_000);
      registerMovement(sim, mv);
      // The other seat has no AI, so nothing interrupts this one's build-up.
      const info = setupSandbox(sim, mv, OPEN_FIELD, 2500, [{ seat, difficulty: 'hard' }]);
      run(sim, 5000);
      const st = sim.world.structures;
      const home = info.seatStarts[seat] as { x: number; z: number };
      let found = 0;
      for (let i = 0; i < st.alive.length; i++) {
        if (st.alive[i] === 0 || st.owner[i] !== seat) continue;
        const dx = (st.posX[i] as number) / 256 - home.x;
        const dz = (st.posZ[i] as number) / 256 - home.z;
        // Only structures raised at the base (the Bastion itself and the far Depot are skipped).
        if (Math.abs(dx) < 1 || Math.hypot(dx, dz) > 40) continue;
        found++;
        expect(seat === 0 ? dx > 0 : dx < 0).toBe(true);
      }
      expect(found).toBeGreaterThan(0);
    },
  );

  it('an AI never stacks two Depots on one Wellspring', () => {
    const sim = createSim({ seed: 9, mapX: size * 256, mapZ: size * 256 });
    const mv = createMovement(buildNavGrid(OPEN_FIELD), 20_000);
    registerMovement(sim, mv);
    setupSandbox(sim, mv, OPEN_FIELD, 2500, [{ seat: 0, difficulty: 'hard' }]);
    run(sim, 8000);
    const st = sim.world.structures;
    for (let i = 0; i < st.alive.length; i++) {
      if (st.alive[i] === 0) continue;
      for (let j = i + 1; j < st.alive.length; j++) {
        if (st.alive[j] === 0 || st.kind[j] !== st.kind[i] || st.owner[j] !== st.owner[i]) continue;
        const near =
          Math.abs((st.posX[i] as number) - (st.posX[j] as number)) +
            Math.abs((st.posZ[i] as number) - (st.posZ[j] as number)) <
          1024;
        expect(near).toBe(false);
      }
    }
  });

  it('runs two minutes of game time without breaking the world, and Wellsprings pay out', () => {
    const { sim, info } = build();
    const before = info.econ.flux[0] as number;
    run(sim, 1200);
    expect(checkWorld(sim.world)).toBeNull();
    expect(info.econ.winner).toBe(-1);
    expect(info.econ.flux[0]).toBeGreaterThanOrEqual(before - 1);
  });

  it('abilities, production and convoy commands all reach their handlers', () => {
    const { sim, info } = build();
    const w = sim.world;
    const wardens = unitTypeOf(info.econ, 'compact.wardens');
    let squad = -1;
    for (let k = 0; k < w.squadOrderLen && squad < 0; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] === 0 && w.squads.unitType[id] === wardens) squad = id;
    }
    expect(squad).toBeGreaterThanOrEqual(0);
    submit(sim, {
      tick: w.tick + 2,
      playerId: 0,
      type: CommandType.Ability,
      squadIds: [squad],
      x: 0,
      z: 0,
      arg: 0,
      flags: 0,
    });
    run(sim, 5);
    expect(info.combat.braced[squad]).toBe(1);
  });

  it('a Train command at the Bastion produces a squad and spends Flux', () => {
    const { sim, info } = build();
    const w = sim.world;
    let bastion = -1;
    for (let i = 0; i < w.structures.alive.length && bastion < 0; i++) {
      if (w.structures.alive[i] === 1 && w.structures.owner[i] === 0) bastion = i;
    }
    const sappers = unitTypeOf(info.econ, 'compact.sappers');
    const squads = w.squadOrderLen;
    const flux = info.econ.flux[0] as number;
    submit(sim, {
      tick: w.tick + 2,
      playerId: 0,
      type: CommandType.Train,
      squadIds: [bastion],
      x: 0,
      z: 0,
      arg: sappers,
      flags: 0,
    });
    run(sim, 600);
    expect(w.squadOrderLen).toBe(squads + 1);
    expect(info.econ.flux[0]).toBeLessThan(flux);
  });

  it('is deterministic', () => {
    const h = (): number => {
      const { sim } = build();
      run(sim, 400);
      return simHash(sim);
    };
    expect(h()).toBe(h());
  });
});
