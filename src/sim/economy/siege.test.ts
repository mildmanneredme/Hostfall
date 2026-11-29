import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../../data/maps';
import { createCombat, createUnitTable, registerCombat } from '../combat';
import { Stance } from '../commands';
import { createSim, stepSim, type Sim } from '../core/tick';
import { compact } from '../factions/compact';
import { economyFor, seatPlayers } from '../factions/contract';
import { buildNavGrid } from '../nav/grid';
import { createMovement, registerMovement } from '../nav/movement';
import { placeFinished, registerEconomy } from './economy';
import { nearestEnemyStructure, registerSiege, SIEGE_PAD } from './siege';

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
  registerSiege(sim, econ, combat.units, combat);
  seatPlayers(sim, econ, seats);
  const w = sim.world;
  let squad = -1;
  for (let k = 0; k < w.squadOrderLen && squad < 0; k++) {
    const id = w.squadOrder[k] as number;
    if (w.squads.owner[id] === 0 && combat.units.unarmed[w.squads.unitType[id] as number] === 0) {
      squad = id;
    }
  }
  return { sim, econ, w, squad, combat };
}

const run = (sim: Sim, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(sim);
};

describe('siege', () => {
  it('a squad beside an enemy structure damages it, and one far away does not', () => {
    const { sim, econ, w, squad } = rig();
    expect(squad).toBeGreaterThanOrEqual(0);
    const x = w.squads.centreX[squad] as number;
    const z = w.squads.centreZ[squad] as number;
    // Kind 1 is the cheapest non-anchor structure; owned by the enemy, on top of the squad.
    const near = placeFinished(w, econ, 1, 1, x, z);
    const far = placeFinished(w, econ, 1, 1, x + 150 * M, z);
    const hp0 = w.structures.hp[near] as number;
    run(sim, 60);
    expect(w.structures.alive[near] === 0 || (w.structures.hp[near] as number) < hp0).toBe(true);
    expect(w.structures.hp[far]).toBe(econ.structHp[1]);
  });

  it('never hits the squad owner’s own structures', () => {
    const { sim, econ, w, squad } = rig();
    const own = placeFinished(
      w,
      econ,
      0,
      1,
      w.squads.centreX[squad] as number,
      w.squads.centreZ[squad] as number,
    );
    run(sim, 60);
    expect(w.structures.hp[own]).toBe(econ.structHp[1]);
  });

  it('removes a structure that runs out of hit points, and the finder skips it', () => {
    const { sim, econ, w, squad } = rig();
    const x = w.squads.centreX[squad] as number;
    const z = w.squads.centreZ[squad] as number;
    const st = placeFinished(w, econ, 1, 1, x, z);
    w.structures.hp[st] = 1;
    expect(nearestEnemyStructure(w, 0, x, z, SIEGE_PAD)).toBe(st);
    run(sim, 60);
    expect(w.structures.alive[st]).toBe(0);
    expect(nearestEnemyStructure(w, 0, x, z, SIEGE_PAD)).toBe(-1);
  });

  it('a Passive squad holds fire', () => {
    const { sim, econ, w, squad } = rig();
    // Every squad of the seat holds fire (the start has several beside each other).
    for (let k = 0; k < w.squadOrderLen; k++) {
      w.squads.stance[w.squadOrder[k] as number] = Stance.Passive;
    }
    const st = placeFinished(
      w,
      econ,
      1,
      1,
      w.squads.centreX[squad] as number,
      w.squads.centreZ[squad] as number,
    );
    run(sim, 60);
    expect(w.structures.hp[st]).toBe(econ.structHp[1]);
  });
  it('artillery does no structure damage while packed or still deploying', () => {
    const { sim, econ, w, squad, combat } = rig();
    const ut = w.squads.unitType[squad] as number;
    // Treat this squad's unit as artillery that needs 5 stationary ticks to deploy.
    combat.units.kind[ut] = 2;
    combat.units.deploy[ut] = 5;
    const x = w.squads.centreX[squad] as number;
    const z = w.squads.centreZ[squad] as number;
    // Other armed squads of the seat must not do the damage for it.
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (id !== squad) w.squads.stance[id] = Stance.Passive;
    }
    const st = placeFinished(w, econ, 1, 1, x, z);
    combat.packed[squad] = 1;
    combat.deployed[squad] = 0;
    run(sim, 3);
    expect(w.structures.hp[st]).toBe(econ.structHp[1]);
    combat.packed[squad] = 0;
    combat.deployed[squad] = 5;
    run(sim, 60);
    expect(
      w.structures.alive[st] === 0 || (w.structures.hp[st] as number) < econ.structHp[1]!,
    ).toBe(true);
  });
});
