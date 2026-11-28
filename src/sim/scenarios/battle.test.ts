import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../../data/maps';
import { enableProfiler, createSim, simHash, stepSim } from '../core/tick';
import { checkWorld } from '../core/world';
import { buildNavGrid } from '../nav/grid';
import { createMovement, registerMovement } from '../nav/movement';
import { setupBattle } from './battle';

function build(soldiers: number) {
  const map = OPEN_FIELD;
  const size = map.cells * map.cellM;
  const sim = createSim({ seed: 1, mapX: size * 256, mapZ: size * 256 });
  const mv = createMovement(buildNavGrid(map), 20_000);
  registerMovement(sim, mv);
  const info = setupBattle(sim, mv, map, soldiers, size);
  return { sim, info };
}

const run = (sim: ReturnType<typeof build>['sim'], ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(sim);
};

describe('battle scenario', () => {
  it('points the scripted side at the player from the very first order', () => {
    const { sim } = build(600);
    run(sim, 2);
    const w = sim.world;
    let checked = 0;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] !== 1 || (w.squads.orderLen[id] as number) === 0) continue;
      const at = id * 8 + (w.squads.orderHead[id] as number);
      // Not the (0, 0) corner: the target is the middle of the player's army.
      expect(w.squads.orderX[at]).toBeGreaterThan(256 * 10);
      expect(w.squads.orderZ[at]).toBeGreaterThan(256 * 10);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('two armies meet and soldiers die on both sides, with the world staying consistent', () => {
    const { sim, info } = build(2000);
    expect(info.soldiers).toBeGreaterThan(1900);
    const w = sim.world;
    const start = w.soldierCount;
    const alive = (o: number): number => {
      let n = 0;
      for (let k = 0; k < w.squadOrderLen; k++) {
        const id = w.squadOrder[k] as number;
        if (w.squads.owner[id] === o) n += w.squads.count[id] as number;
      }
      return n;
    };
    const a0 = alive(0);
    const b0 = alive(1);
    run(sim, 3500); // 350 s: the scripted side has to cross the map first
    expect(w.soldierCount).toBeLessThan(start);
    expect(alive(0)).toBeLessThan(a0);
    expect(alive(1)).toBeLessThan(b0);
    expect(checkWorld(w)).toBeNull();
  });

  it('is deterministic', () => {
    const hash = (): number => {
      const { sim } = build(1000);
      run(sim, 600);
      return simHash(sim);
    };
    expect(hash()).toBe(hash());
  });

  it('10,000 soldiers: reports the per-system cost of a clash', () => {
    const { sim, info } = build(10_000);
    expect(info.soldiers).toBeGreaterThan(9_500);
    const p = enableProfiler(sim, () => performance.now());
    run(sim, 600);
    const line = p.names
      .map((n, i) => `${n} ${(p.mean[i] as number).toFixed(2)}`)
      .filter((_, i) => (p.mean[i] as number) > 0.05)
      .join(', ');
    console.log(
      `battle 10k: tick mean ${p.tickMean.toFixed(2)} ms, max ${p.tickMax.toFixed(2)} ms; ${line}`,
    );
    expect(sim.world.soldierCount).toBeLessThan(info.soldiers);
    expect(checkWorld(sim.world)).toBeNull();
  });
});
