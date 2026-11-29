import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../../data/maps';
import { enableProfiler, createSim, simHash, stepSim } from '../core/tick';
import { CommandType } from '../commands';
import { checkWorld, compactSoldiers, killSoldier } from '../core/world';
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

describe('skirmish AI', () => {
  const owned = (sim: ReturnType<typeof build>['sim'], o: number): number => {
    const w = sim.world;
    let n = 0;
    for (let k = 0; k < w.squadOrderLen; k++) {
      if (w.squads.owner[w.squadOrder[k] as number] === o) n++;
    }
    return n;
  };

  it('waits through its opening, then moves out', () => {
    const { sim } = build(600);
    const w = sim.world;
    const moving = (): number => {
      let n = 0;
      for (let k = 0; k < w.squadOrderLen; k++) {
        const id = w.squadOrder[k] as number;
        if (w.squads.owner[id] === 1 && (w.squads.orderLen[id] as number) > 0) n++;
      }
      return n;
    };
    run(sim, 100);
    expect(moving()).toBe(0);
    run(sim, 100);
    expect(moving()).toBeGreaterThan(0);
  });

  it('pulls a badly hurt squad back and keeps it out of the fight', () => {
    const { sim } = build(600);
    const w = sim.world;
    let victim = -1;
    for (let k = 0; k < w.squadOrderLen && victim < 0; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] === 1) victim = id;
    }
    while ((w.squads.count[victim] as number) > 1) killSoldier(w, w.squads.first[victim] as number);
    compactSoldiers(w);
    run(sim, 300);
    const at = victim * 8 + (w.squads.orderHead[victim] as number);
    expect(w.squads.orderKind[at]).toBe(CommandType.Retreat);
    run(sim, 600);
    // Never sent back in: its order stays the retreat or nothing.
    const kind =
      (w.squads.orderLen[victim] as number) > 0
        ? w.squads.orderKind[victim * 8 + (w.squads.orderHead[victim] as number)]
        : CommandType.Retreat;
    expect(kind).toBe(CommandType.Retreat);
  });

  it('beats a player who never fights back', () => {
    const { sim } = build(600);
    const w = sim.world;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] === 0) w.squads.stance[id] = 3; // Passive
    }
    run(sim, 3000);
    expect(owned(sim, 0)).toBe(0);
    expect(owned(sim, 1)).toBeGreaterThan(0);
    expect(checkWorld(w)).toBeNull();
  });
});

describe('battle scenario', () => {
  it('the AI side marches out after its opening and aims at the player', () => {
    const { sim } = build(600);
    run(sim, 200);
    const w = sim.world;
    let checked = 0;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (w.squads.owner[id] !== 1 || (w.squads.orderLen[id] as number) === 0) continue;
      const at = id * 8 + (w.squads.orderHead[id] as number);
      // Aimed at a player squad, in the western half, not at the (0, 0) corner.
      expect(w.squads.orderX[at]).toBeGreaterThan(256 * 10);
      expect(w.squads.orderX[at]).toBeLessThan(sim.mapX / 2);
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
