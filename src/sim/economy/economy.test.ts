import { describe, expect, it } from 'vitest';
import { TEST_STRUCTURES } from '../../data/structures';
import { TEST_UNITS } from '../../data/units';
import { createSim, simHash, stepSim, type Sim } from '../core/tick';
import { createSquad } from '../core/world';
import {
  addWellspring,
  canFieldSquad,
  createEconomy,
  damageStructure,
  DOMINION_TICKS,
  FLUX_SCALE,
  fluxOf,
  grantFlux,
  MatchResult,
  NO_OWNER,
  PlaceResult,
  placeFinished,
  placeStructure,
  registerEconomy,
  spendFlux,
} from './economy';

const M = 256;
const KEEP = 0;
const DEPOT = 1;

function rig(players = 2) {
  const sim = createSim({ seed: 1, mapX: 400 * M, mapZ: 400 * M });
  const econ = createEconomy({
    players,
    units: TEST_UNITS,
    structures: TEST_STRUCTURES,
    builders: [0],
  });
  registerEconomy(sim, econ);
  return { sim, econ, w: sim.world };
}

const run = (sim: Sim, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(sim);
};

function squad(w: Sim['world'], owner: number, unit: number, count: number, x: number, z: number) {
  return createSquad(w, {
    owner,
    unitType: unit,
    count,
    hp: 50,
    x: x * M,
    z: z * M,
    facing: 0,
    formation: 0,
    stance: 0,
  });
}

describe('wellsprings and flux', () => {
  it('an unclaimed wellspring emits nothing; a finished depot claims it and pays its owner', () => {
    const { sim, econ, w } = rig();
    addWellspring(w, 100 * M, 100 * M);
    run(sim, 20);
    expect(w.wellsprings.owner[0]).toBe(NO_OWNER);
    expect(fluxOf(econ, 0)).toBe(0);

    placeFinished(w, econ, 0, DEPOT, 104 * M, 100 * M);
    run(sim, 100);
    expect(w.wellsprings.owner[0]).toBe(0);
    // About 2 Flux per second for just under 10 seconds.
    expect(fluxOf(econ, 0)).toBeGreaterThan(15);
    expect(fluxOf(econ, 0)).toBeLessThanOrEqual(20);
    expect(fluxOf(econ, 1)).toBe(0);
  });

  it('an unfinished depot claims nothing, and losing it releases the wellspring', () => {
    const { sim, econ, w } = rig();
    addWellspring(w, 100 * M, 100 * M);
    const i = placeStructure(w, econ, sim, 0, DEPOT, 100 * M, 100 * M);
    expect(i).toBe(PlaceResult.CannotAfford);
    grantFlux(econ, 0, 200);
    const d = placeStructure(w, econ, sim, 0, DEPOT, 100 * M, 100 * M);
    expect(d).toBeGreaterThanOrEqual(0);
    run(sim, 20);
    expect(w.wellsprings.owner[0]).toBe(NO_OWNER);
    w.structures.progress[d] = TEST_STRUCTURES[DEPOT]!.buildTicks;
    run(sim, 10);
    expect(w.wellsprings.owner[0]).toBe(0);
    expect(damageStructure(w, d, 100_000)).toBe(true);
    run(sim, 10);
    expect(w.wellsprings.owner[0]).toBe(NO_OWNER);
  });

  it('spending needs the Flux and takes exactly the cost', () => {
    const { econ } = rig();
    grantFlux(econ, 0, 10);
    expect(spendFlux(econ, 0, 11)).toBe(false);
    expect(spendFlux(econ, 0, 4)).toBe(true);
    expect(econ.flux[0]).toBe(6 * FLUX_SCALE);
  });
});

describe('command points and the soldier cap', () => {
  it('counts what is fielded, rounding partial squads up, and refuses beyond the cap', () => {
    const { sim, econ, w } = rig();
    econ.cpCap[0] = 30;
    squad(w, 0, 0, 20, 50, 50); // a full guard squad: 20 CP
    run(sim, 1);
    expect(econ.cpUsed[0]).toBe(20);
    expect(canFieldSquad(econ, 0, 0, 10)).toBe(true); // 20 + 10
    expect(canFieldSquad(econ, 0, 0, 11)).toBe(false); // 20 + 11
    squad(w, 0, 0, 3, 60, 60); // 3 of 20 soldiers: 3 CP
    run(sim, 1);
    expect(econ.cpUsed[0]).toBe(23);
    expect(econ.cpUsed[1]).toBe(0);
  });
});

describe('structures', () => {
  it('only builders in reach finish a structure, one tick of progress each', () => {
    const { sim, econ, w } = rig();
    grantFlux(econ, 0, 500);
    const d = placeStructure(w, econ, sim, 0, DEPOT, 200 * M, 200 * M);
    expect(fluxOf(econ, 0)).toBe(350);
    squad(w, 0, 1, 10, 200 * 1, 200 * 1); // not a builder, far away
    squad(w, 0, 0, 10, 205, 200); // builder in reach
    run(sim, 10);
    expect(w.structures.progress[d]).toBe(10);
    squad(w, 0, 0, 10, 201, 200); // a second builder
    run(sim, 10);
    expect(w.structures.progress[d]).toBe(30);
    run(sim, 100);
    expect(w.structures.progress[d]).toBe(TEST_STRUCTURES[DEPOT]!.buildTicks); // capped
  });

  it('a builder out of reach does nothing; the enemy cannot finish it', () => {
    const { sim, econ, w } = rig();
    grantFlux(econ, 0, 500);
    const d = placeStructure(w, econ, sim, 0, DEPOT, 200 * M, 200 * M);
    squad(w, 0, 0, 10, 300, 300);
    squad(w, 1, 0, 10, 200, 200);
    run(sim, 20);
    expect(w.structures.progress[d]).toBe(0);
  });

  it('placement is refused for a bad kind, player, spot or empty purse', () => {
    const { sim, econ, w } = rig();
    expect(placeStructure(w, econ, sim, 0, 9, 10, 10)).toBe(PlaceResult.BadKind);
    expect(placeStructure(w, econ, sim, 3, DEPOT, 10, 10)).toBe(PlaceResult.BadPlayer);
    expect(placeStructure(w, econ, sim, 0, DEPOT, -1, 10)).toBe(PlaceResult.OutOfMap);
    expect(placeStructure(w, econ, sim, 0, DEPOT, 10, 10)).toBe(PlaceResult.CannotAfford);
  });

  it('damage lowers hit points and destroys at zero', () => {
    const { econ, w } = rig();
    const i = placeFinished(w, econ, 0, DEPOT, 10, 10);
    expect(damageStructure(w, i, 100)).toBe(false);
    expect(w.structures.hp[i]).toBe(500);
    expect(damageStructure(w, i, 500)).toBe(true);
    expect(w.structures.alive[i]).toBe(0);
    expect(damageStructure(w, i, 5)).toBe(false);
  });
});

describe('win conditions', () => {
  it('Annihilation: losing every finished anchor defeats a player and the other wins', () => {
    const { sim, econ, w } = rig();
    placeFinished(w, econ, 0, KEEP, 50 * M, 50 * M);
    const k1 = placeFinished(w, econ, 1, KEEP, 350 * M, 350 * M);
    const k1b = placeFinished(w, econ, 1, KEEP, 340 * M, 350 * M);
    run(sim, 5);
    expect(econ.winner).toBe(MatchResult.Undecided);
    damageStructure(w, k1, 99_999);
    run(sim, 5);
    expect(econ.winner).toBe(MatchResult.Undecided); // one anchor left
    damageStructure(w, k1b, 99_999);
    run(sim, 5);
    expect(econ.defeated[1]).toBe(1);
    expect(econ.winner).toBe(0);
  });

  it('a player who never had an anchor is not defeated by having none', () => {
    const { sim, econ } = rig();
    run(sim, 50);
    expect(econ.winner).toBe(MatchResult.Undecided);
  });

  it('losing the last anchors of both sides together is a draw', () => {
    const { sim, econ, w } = rig();
    const a = placeFinished(w, econ, 0, KEEP, 50 * M, 50 * M);
    const b = placeFinished(w, econ, 1, KEEP, 350 * M, 350 * M);
    run(sim, 3);
    damageStructure(w, a, 99_999);
    damageStructure(w, b, 99_999);
    run(sim, 3);
    expect(econ.winner).toBe(MatchResult.Draw);
  });

  it('an anchor lost before the first win check still defeats its owner', () => {
    const { sim, econ, w } = rig();
    placeFinished(w, econ, 0, KEEP, 50 * M, 50 * M);
    const k = placeFinished(w, econ, 1, KEEP, 350 * M, 350 * M);
    damageStructure(w, k, 99_999); // before any tick has run
    run(sim, 3);
    expect(econ.defeated[1]).toBe(1);
    expect(econ.winner).toBe(0);
  });

  it('a draw is not a player id', () => {
    expect(MatchResult.Draw).toBeLessThan(0);
    expect(MatchResult.Draw).not.toBe(MatchResult.Undecided);
  });

  it('a faction failure rule can defeat a player', () => {
    const { sim, econ } = rig();
    econ.defeatRule[1] = () => true;
    run(sim, 3);
    expect(econ.defeated[1]).toBe(1);
    expect(econ.winner).toBe(0);
  });

  it('Dominion: more than half the wellsprings held for 120 s wins; less resets the count', () => {
    const { sim, econ, w } = rig();
    for (let i = 0; i < 5; i++) addWellspring(w, (50 + i * 60) * M, 200 * M);
    const owned = [0, 1, 2].map((i) =>
      placeFinished(w, econ, 0, DEPOT, (50 + i * 60) * M, 200 * M),
    );
    run(sim, DOMINION_TICKS - 20);
    expect(econ.dominion[0]).toBeGreaterThan(DOMINION_TICKS - 40);
    expect(econ.winner).toBe(MatchResult.Undecided);
    // Lose one: 2 of 5 is not a majority, the countdown starts over.
    damageStructure(w, owned[2]!, 99_999);
    run(sim, 10);
    expect(econ.dominion[0]).toBe(0);
    placeFinished(w, econ, 0, DEPOT, (50 + 2 * 60) * M, 200 * M);
    run(sim, DOMINION_TICKS + 10);
    expect(econ.winner).toBe(0);
  });

  it('exactly half is not enough', () => {
    const { sim, econ, w } = rig();
    for (let i = 0; i < 4; i++) addWellspring(w, (50 + i * 60) * M, 200 * M);
    placeFinished(w, econ, 0, DEPOT, 50 * M, 200 * M);
    placeFinished(w, econ, 0, DEPOT, 110 * M, 200 * M);
    run(sim, DOMINION_TICKS + 50);
    expect(econ.winner).toBe(MatchResult.Undecided);
  });
});

describe('determinism', () => {
  it('two identical runs hash identically, and the economy state is part of the hash', () => {
    const play = (grant: number): number => {
      const { sim, econ, w } = rig();
      addWellspring(w, 100 * M, 100 * M);
      placeFinished(w, econ, 0, DEPOT, 100 * M, 100 * M);
      grantFlux(econ, 1, grant);
      run(sim, 200);
      return simHash(sim);
    };
    expect(play(0)).toBe(play(0));
    expect(play(0)).not.toBe(play(5));
  });
});
