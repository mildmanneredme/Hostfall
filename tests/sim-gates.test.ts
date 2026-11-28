import { runInNewContext } from 'node:vm';
import { setFlagsFromString } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { checkWorld, createSim, enableProfiler, simHash, stepSim, type Sim } from '../src/sim/core';
import { OPEN_FIELD } from '../src/data/maps';
import { buildNavGrid } from '../src/sim/nav/grid';
import { createMovement, registerMovement } from '../src/sim/nav/movement';
import { setupStress, stressCommands } from '../src/sim/scenarios/stress';

const MAP_M = OPEN_FIELD.cells * OPEN_FIELD.cellM;
const GRID = buildNavGrid(OPEN_FIELD);

function newStress(seed: number, soldiers: number): Sim {
  const sim = createSim({ seed, mapX: MAP_M * 256, mapZ: MAP_M * 256 });
  const mv = createMovement(GRID, 16384);
  registerMovement(sim, mv);
  setupStress(sim, mv, soldiers, MAP_M);
  return sim;
}

/** Runs `ticks` ticks and returns the hash at every 50th. */
function run(sim: Sim, ticks: number): number[] {
  const hashes: number[] = [];
  for (let t = 0; t < ticks; t++) {
    stressCommands(sim);
    stepSim(sim);
    if (sim.world.tick % 50 === 0) hashes.push(simHash(sim));
  }
  return hashes;
}

describe('determinism gate (architecture doc 4.1)', () => {
  it('runs a 3,000-tick stress battle twice to the same hash at every checkpoint', () => {
    const a = newStress(2024, 3000);
    const b = newStress(2024, 3000);
    const ha = run(a, 3000);
    const hb = run(b, 3000);
    expect(ha.length).toBe(60);
    expect(hb).toEqual(ha);
    expect(checkWorld(a.world)).toBeNull();
    // The scenario really did something: soldiers died and were replaced, orders flowed.
    expect(new Set(ha).size).toBe(ha.length);
    expect(a.queue.applied).toBeGreaterThan(100);
  }, 30_000);

  it('a different seed gives a different battle', () => {
    const a = run(newStress(1, 1000), 200);
    const b = run(newStress(2, 1000), 200);
    expect(b).not.toEqual(a);
  });

  it('restoring a copy of the world mid-way continues to the same hash', () => {
    const full = newStress(77, 2000);
    const reference = run(full, 3000);

    const first = newStress(77, 2000);
    run(first, 1500);
    // The world and the command queue are the whole mutable state; one structuredClone
    // keeps the soldier arrays shared between `world.soldiers` and `world.soldierFields`.
    const saved = structuredClone({ world: first.world, queue: first.queue });
    const resumed: Sim = { ...first, world: saved.world, queue: saved.queue };
    const tail = run(resumed, 1500);
    expect(tail).toEqual(reference.slice(30));
    expect(simHash(resumed)).toBe(simHash(full));
  });

  it('profiling does not change the simulation', () => {
    const plain = newStress(5, 1500);
    const timed = newStress(5, 1500);
    let clock = 0;
    enableProfiler(timed, () => (clock += 0.01));
    expect(run(timed, 400)).toEqual(run(plain, 400));
  });
});

describe('allocation gate', () => {
  it('200 stress ticks at 10,000 soldiers grow the heap by under 1 MB', () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const sim = newStress(9, 10_000);
    run(sim, 100); // warm up: JIT, first-touch pages
    gc();
    const before = process.memoryUsage().heapUsed;
    // Commands are built by the test, so keep their count (and its garbage) small: 40.
    run(sim, 200);
    gc();
    const growth = process.memoryUsage().heapUsed - before;
    expect(growth).toBeLessThan(1024 * 1024);
  });
});
