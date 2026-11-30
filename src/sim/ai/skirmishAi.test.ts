import { describe, expect, it } from 'vitest';
import { createSim, stepSim } from '../core/tick';
import { createSquad, destroySquad } from '../core/world';
import { createSkirmishAi, registerSkirmishAi } from './skirmishAi';

describe('skirmish AI orders', () => {
  const spec = (owner: number, x: number) => ({
    owner,
    unitType: 0,
    count: 4,
    hp: 10,
    x: 256 * x,
    z: 256 * 100,
    facing: 0,
    formation: 0,
    stance: 0,
  });

  it('a small fixed army still moves out (no gathering without an economy)', () => {
    const sim = createSim({ seed: 1, mapX: 256 * 400, mapZ: 256 * 400 });
    const ai = createSkirmishAi(1, 'normal', new Uint16Array(8).fill(10), 0, 0);
    registerSkirmishAi(sim, ai);
    const mine = [createSquad(sim.world, spec(1, 300)), createSquad(sim.world, spec(1, 310))];
    createSquad(sim.world, spec(0, 100));
    for (let i = 0; i < 200; i++) stepSim(sim);
    for (const id of mine) expect(sim.world.squads.orderLen[id]).toBeGreaterThan(0);
  });

  it('with gathering on, waits for a full wave before the first order', () => {
    const sim = createSim({ seed: 1, mapX: 256 * 400, mapZ: 256 * 400 });
    const ai = createSkirmishAi(1, 'normal', new Uint16Array(8).fill(10), 0, 0, 0, true);
    registerSkirmishAi(sim, ai);
    const mine: number[] = [];
    for (let i = 0; i < 5; i++) mine.push(createSquad(sim.world, spec(1, 300 + i * 4)));
    createSquad(sim.world, spec(0, 100));
    for (let i = 0; i < 200; i++) stepSim(sim);
    for (const id of mine) expect(sim.world.squads.orderLen[id]).toBe(0); // 5 < wave of 6
    mine.push(createSquad(sim.world, spec(1, 330)));
    for (let i = 0; i < 100; i++) stepSim(sim);
    for (const id of mine) expect(sim.world.squads.orderLen[id]).toBeGreaterThan(0);
  });
});

describe('skirmish AI reinforcements', () => {
  const at = (owner: number, x: number, count = 10) => ({
    owner,
    unitType: 0,
    count,
    hp: 10,
    x: 256 * x,
    z: 256 * 100,
    facing: 0,
    formation: 0,
    stance: 0,
  });
  const setup = () => {
    const sim = createSim({ seed: 1, mapX: 256 * 400, mapZ: 256 * 400 });
    const ai = createSkirmishAi(
      1,
      'normal',
      new Uint16Array(8).fill(10),
      256 * 300,
      256 * 100,
      0,
      true,
    );
    registerSkirmishAi(sim, ai);
    createSquad(sim.world, at(0, 100));
    const wave: number[] = [];
    for (let i = 0; i < 6; i++) wave.push(createSquad(sim.world, at(1, 300 + i)));
    for (let i = 0; i < 300; i++) stepSim(sim);
    for (const id of wave) expect(sim.world.squads.orderLen[id]).toBeGreaterThan(0);
    return { sim, ai };
  };

  it('a lone fresh squad waits at the rally point, then goes once no company is coming', () => {
    const { sim } = setup();
    const lone = createSquad(sim.world, at(1, 300));
    for (let i = 0; i < 200; i++) stepSim(sim);
    expect(sim.world.squads.orderLen[lone]).toBe(0);
    for (let i = 0; i < 700; i++) stepSim(sim);
    expect(sim.world.squads.orderLen[lone]).toBeGreaterThan(0);
  });

  it('three fresh squads go together without waiting out the hold', () => {
    const { sim } = setup();
    const group = [0, 1, 2].map((i) => createSquad(sim.world, at(1, 300 + i)));
    for (let i = 0; i < 100; i++) stepSim(sim);
    for (const id of group) expect(sim.world.squads.orderLen[id]).toBeGreaterThan(0);
  });

  it('a squad that retreated and was built back up at the rally point rejoins', () => {
    const { sim, ai } = setup();
    const back = createSquad(sim.world, at(1, 300, 10));
    ai.retreating[back] = 1;
    for (let i = 0; i < 1000; i++) stepSim(sim);
    expect(ai.retreating[back]).toBe(0);
    expect(sim.world.squads.orderLen[back]).toBeGreaterThan(0);
  });
});

describe('skirmish AI bookkeeping', () => {
  it('a recycled squad id does not inherit the retreat of the squad that died on it', () => {
    const sim = createSim({ seed: 1, mapX: 256 * 400, mapZ: 256 * 400 });
    const ai = createSkirmishAi(1, 'normal', new Uint16Array(8).fill(10), 0, 0);
    registerSkirmishAi(sim, ai);
    const spec = {
      owner: 1,
      unitType: 0,
      count: 4,
      hp: 10,
      x: 256 * 100,
      z: 256 * 100,
      facing: 0,
      formation: 0,
      stance: 0,
    };
    const id = createSquad(sim.world, spec);
    ai.retreating[id] = 1;
    stepSim(sim);
    expect(ai.retreating[id]).toBe(1); // alive: kept
    destroySquad(sim.world, id);
    stepSim(sim);
    expect(ai.retreating[id]).toBe(0);
    // Free ids are handed out in ring order: build squads until the dead one's id comes round.
    let again = -1;
    for (let i = 0; i < 2000 && again !== id; i++) again = createSquad(sim.world, spec);
    expect(again).toBe(id);
    stepSim(sim);
    expect(ai.retreating[id]).toBe(0);
  });
});
