import { describe, expect, it } from 'vitest';
import { createSim, stepSim } from '../core/tick';
import { createSquad, destroySquad } from '../core/world';
import { createSkirmishAi, registerSkirmishAi } from './skirmishAi';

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
