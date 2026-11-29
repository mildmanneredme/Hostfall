import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../src/data/maps';
import { createCombat, createUnitTable, registerCombat } from '../src/sim/combat';
import { createSim, stepSim } from '../src/sim/core';
import { createSquad, killSoldier } from '../src/sim/core/world';
import { grantFlux, registerEconomy, unitTypeOf } from '../src/sim/economy/economy';
import { registerProduction } from '../src/sim/economy/production';
import { registerSupply } from '../src/sim/economy/supply';
import { compact } from '../src/sim/factions/compact';
import { economyFor, seatPlayers } from '../src/sim/factions/contract';
import { buildNavGrid } from '../src/sim/nav/grid';
import { createMovement, placeSquad, registerMovement } from '../src/sim/nav/movement';

/**
 * Supply, economy and production under load (M7-T4 review): two Compact players with about
 * 10,000 soldiers between them, a quarter of every squad dead, plenty of Flux, so reinforcement
 * (which shifts the soldier arrays) is exercised on every tick it is allowed.
 */
describe('supply and production under load (M7-T4)', () => {
  it('10,000 Compact soldiers with reinforcement stay inside the tick budget', () => {
    const size = OPEN_FIELD.cells * OPEN_FIELD.cellM;
    const grid = buildNavGrid(OPEN_FIELD);
    const run = (): { mean: number; p99: number; max: number; added: number } => {
      const sim = createSim({ seed: 5, mapX: size * 256, mapZ: size * 256 });
      const seats = [
        { module: compact, player: 0, x: 120 * 256, z: (size / 2) * 256 },
        { module: compact, player: 1, x: (size - 120) * 256, z: (size / 2) * 256 },
      ];
      const { econ, defs } = economyFor(seats);
      const mv = createMovement(grid, 20_000);
      registerMovement(sim, mv);
      const combat = createCombat(createUnitTable(defs.units), mv);
      registerCombat(sim, combat);
      registerEconomy(sim, econ);
      registerSupply(sim, econ, combat.halfRate);
      registerProduction(sim, econ, mv);
      seatPlayers(sim, econ, seats);
      const w = sim.world;
      for (let p = 0; p < 2; p++) {
        econ.cpCap[p] = 100_000;
        grantFlux(econ, p, 1_000_000);
      }
      const wardens = unitTypeOf(econ, 'compact.wardens');
      const per = econ.unitSquad[wardens] as number;
      const perSide = Math.floor(5000 / per);
      for (let p = 0; p < 2; p++) {
        const cx = (p === 0 ? 120 : size - 120) * 256;
        for (let i = 0; i < perSide; i++) {
          const id = createSquad(w, {
            owner: p,
            unitType: wardens,
            count: per,
            hp: econ.unitHp[wardens] as number,
            x: cx + ((i % 10) - 5) * 6 * 256,
            z: (size / 2 + (Math.floor(i / 10) - 4) * 6) * 256,
            facing: p === 0 ? 0 : 32768,
            formation: 0,
            stance: 0,
          });
          if (id < 0) break;
          placeSquad(w, mv, id);
          const first = w.squads.first[id] as number;
          for (let k = 0; k < per / 4; k++) killSoldier(w, first);
        }
      }
      const start = w.soldierCount;
      const TICKS = 600;
      const times = new Float64Array(TICKS);
      let total = 0;
      for (let t = 0; t < TICKS; t++) {
        const a = performance.now();
        stepSim(sim);
        const ms = performance.now() - a;
        times[t] = ms;
        total += ms;
      }
      times.sort();
      return {
        mean: total / TICKS,
        p99: times[Math.floor(TICKS * 0.99)] as number,
        max: times[TICKS - 1] as number,
        added: w.soldierCount - start,
      };
    };
    run(); // warm-up
    const r = run();
    const baseline = JSON.parse(readFileSync('bench/baseline.json', 'utf8')) as {
      ceilingTickMs: number;
    };
    console.log(
      `supply load: mean ${r.mean.toFixed(2)} ms, p99 ${r.p99.toFixed(2)} ms, max ${r.max.toFixed(2)} ms, ${r.added} soldiers net added`,
    );
    expect(r.added, 'reinforcement ran').toBeGreaterThan(0);
    expect(r.mean, 'mean tick').toBeLessThan(baseline.ceilingTickMs);
    expect(r.p99, 'p99 tick against the 30 ms worst-case budget').toBeLessThan(30);
  });
});
