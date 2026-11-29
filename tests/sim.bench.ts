import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { createRng, createSim, rngBelow, stepSim } from '../src/sim/core';
import { CHOKE_POINTS } from '../src/data/maps';
import { buildNavGrid } from '../src/sim/nav/grid';
import {
  createPathfinder,
  pathStatus,
  PathStatus,
  releasePath,
  requestPath,
  stepPathfinder,
} from '../src/sim/nav/pathfinder';
import { createSpatialHash, queryRadius, rebuildSpatialHash } from '../src/sim/nav/spatialHash';
import { OPEN_FIELD } from '../src/data/maps';
import { createMovement, registerMovement } from '../src/sim/nav/movement';
import { CommandType } from '../src/sim/commands';
import { giveOrder } from '../src/sim/core/commandQueue';
import { setupMarch, spawnGrid } from '../src/sim/scenarios/march';
import { setupSwarm } from '../src/sim/scenarios/swarm';
import { setupStress, stressCommands } from '../src/sim/scenarios/stress';
import { setupBattle } from '../src/sim/scenarios/battle';

/**
 * Sim benchmark gate (performance doc, automated gates). The stress run at 10,000 soldiers
 * for 600 ticks is timed, divided by a fixed calibration loop (which cancels most of the
 * difference between machines) and compared with `bench/baseline.json`. It fails when the
 * ratio is more than `tolerance` above the baseline, or the mean tick is over the ceiling.
 * Update the baseline only in a PR that says why.
 */

const TICKS = 300;
const OPEN_GRID = buildNavGrid(OPEN_FIELD);
const RUNS = 6;

interface Baseline {
  ratio: number;
  tolerance: number;
  ceilingTickMs: number;
}

/** Fixed integer workload: xorshift over a small typed array. */
function calibrate(): number {
  const a = new Int32Array(1024);
  let x = 123456789;
  for (let i = 0; i < 6_000_000; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    a[i & 1023] = (a[(i + 1) & 1023] as number) + x;
  }
  return a[7] as number;
}

function stress(): void {
  const sim = createSim({ seed: 1, mapX: 768 * 256, mapZ: 768 * 256 });
  const mv = createMovement(OPEN_GRID, 16384);
  registerMovement(sim, mv);
  setupStress(sim, mv, 10_000, 768);
  for (let t = 0; t < TICKS; t++) {
    stressCommands(sim);
    stepSim(sim);
  }
}

/** Fastest of `RUNS` timed runs after four warm-ups, in milliseconds (noise only adds time). */
function timeMs(fn: () => unknown): number {
  for (let i = 0; i < 4; i++) fn();
  const samples: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  return samples[0] as number;
}

/**
 * Fastest paired ratio of `RUNS` rounds after warm-ups. Each round times the calibration loop
 * and the stress run back to back, so a slow stretch on a shared runner slows both and
 * cancels; only the best round is kept (noise only adds time). Returns the best ratio with the
 * stress time of that round.
 */
function pairedRatio(): { ratio: number; stressMs: number; calibrationMs: number } {
  for (let i = 0; i < 2; i++) {
    calibrate();
    stress();
  }
  let best = { ratio: Infinity, stressMs: 0, calibrationMs: 0 };
  for (let i = 0; i < RUNS; i++) {
    const c0 = performance.now();
    calibrate();
    const calibrationMs = performance.now() - c0;
    const s0 = performance.now();
    stress();
    const stressMs = performance.now() - s0;
    const ratio = stressMs / calibrationMs;
    if (ratio < best.ratio) best = { ratio, stressMs, calibrationMs };
  }
  return best;
}

describe('sim benchmark', () => {
  it('keeps the stress tick within the committed baseline', () => {
    const baseline = JSON.parse(readFileSync('bench/baseline.json', 'utf8')) as Baseline;
    const { ratio, stressMs, calibrationMs } = pairedRatio();
    const tickMs = stressMs / TICKS;
    if (process.env.BENCH_OUT)
      writeFileSync(process.env.BENCH_OUT, JSON.stringify({ ratio, tickMs }));
    const limit = baseline.ratio * (1 + baseline.tolerance);
    console.log(
      `calibration ${calibrationMs.toFixed(2)} ms, stress ${stressMs.toFixed(1)} ms ` +
        `(${tickMs.toFixed(3)} ms/tick), ratio ${ratio.toFixed(4)} ` +
        `(committed baseline ${baseline.ratio}, limit ${limit.toFixed(4)})`,
    );
    expect(tickMs, 'absolute ceiling').toBeLessThan(baseline.ceilingTickMs);
    expect(ratio, 'cost against the committed baseline').toBeLessThan(limit);
  });
});

describe('spatial hash benchmark (M3-T2)', () => {
  const MAP = 768 * 256;
  const N = 10_000;
  const x = new Int32Array(N);
  const z = new Int32Array(N);
  const rng = createRng(4);
  for (let i = 0; i < N; i++) {
    x[i] = rngBelow(rng, MAP);
    z[i] = rngBelow(rng, MAP);
  }
  const hash = createSpatialHash(MAP, MAP, N);

  it('rebuilds 10,000 soldiers in under 1 ms', () => {
    const ms = timeMs(() => {
      for (let i = 0; i < 20; i++) rebuildSpatialHash(hash, x, z, N);
    });
    const perRebuild = ms / 20;
    console.log(`spatial hash rebuild ${perRebuild.toFixed(3)} ms for ${N} soldiers`);
    expect(perRebuild).toBeLessThan(1);
  });

  it('rebuilding and querying allocate nothing', () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const out = new Int32Array(256);
    for (let i = 0; i < 20; i++) rebuildSpatialHash(hash, x, z, N);
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 300; i++) {
      rebuildSpatialHash(hash, x, z, N);
      queryRadius(hash, x, z, x[i]!, z[i]!, 2048, out);
    }
    gc();
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(1_000_000);
  });
});

describe('pathfinder benchmark (M3-T3)', () => {
  it('200 simultaneous requests are spread over ticks, ticks stay inside the node and time budget', () => {
    const grid = buildNavGrid(CHOKE_POINTS);
    // Two warm-up rounds so the JIT has seen the search; the third round is measured.
    for (let round = 0; round < 3; round++) runRound(round === 2);

    function runRound(measure: boolean): void {
      const t0 = performance.now();
      const p = createPathfinder(grid);
      const buildMs = performance.now() - t0;
      const rng = createRng(77);
      const handles: number[] = [];
      for (let i = 0; i < 200; i++) {
        handles.push(
          requestPath(
            p,
            (20 + rngBelow(rng, 300)) * 256,
            (20 + rngBelow(rng, 300)) * 256,
            (450 + rngBelow(rng, 300)) * 256,
            (450 + rngBelow(rng, 300)) * 256,
            1 + (i % 3),
          ),
        );
      }
      let ticks = 0;
      let worstNodes = 0;
      const times: number[] = [];
      while (handles.some((h) => pathStatus(p, h) === PathStatus.Pending) && ticks < 1000) {
        const a = performance.now();
        const nodes = stepPathfinder(p);
        times.push(performance.now() - a);
        worstNodes = Math.max(worstNodes, nodes);
        ticks++;
      }
      times.sort((x, y) => x - y);
      const p95Ms = times[Math.floor(times.length * 0.95)] as number;
      const maxMs = times[times.length - 1] as number;
      for (const h of handles) releasePath(p, h);
      console.log(
        `pathfinder: build ${buildMs.toFixed(1)} ms, 200 requests in ${ticks} ticks, ` +
          `${p.totalExpanded} expansions, tick p95 ${p95Ms.toFixed(3)} ms, max ${maxMs.toFixed(3)} ms`,
      );
      if (measure) {
        expect(handles.every((h) => h >= 0)).toBe(true);
        expect(ticks).toBeLessThan(1000);
        // The node count is exact; the time limit uses p95 because a single tick can be hit by
        // a GC pause or a shared-runner stall that says nothing about the search.
        expect(worstNodes).toBeLessThanOrEqual(p.nodeBudget + 8);
        expect(p95Ms).toBeLessThan(4);
      }
    }
  });
});

describe('tier-cap tick budgets (M3-T6)', () => {
  // docs/04: desktop tier cap is 10,000 soldiers; average tick 12 ms, worst 30 ms.
  it.each([
    ['march', setupMarch],
    ['swarm', setupSwarm],
  ] as const)('%s at 10,000 soldiers stays inside the tick budget', (name, setup) => {
    const run = (): { mean: number; p99: number; max: number; soldiers: number } => {
      const sim = createSim({ seed: 1, mapX: 768 * 256, mapZ: 768 * 256 });
      const mv = createMovement(OPEN_GRID, 16384);
      registerMovement(sim, mv);
      const info = setup(sim, mv, 10_000, 768);
      const times: number[] = [];
      for (let t = 0; t < 700; t++) {
        const a = performance.now();
        stepSim(sim);
        times.push(performance.now() - a);
      }
      times.sort((x, y) => x - y);
      const mean = times.reduce((x, y) => x + y, 0) / times.length;
      return {
        mean,
        p99: times[Math.floor(times.length * 0.99)] as number,
        max: times[times.length - 1] as number,
        soldiers: info.soldiers,
      };
    };
    run(); // warm-up round: the first ticks include JIT compilation
    const r = run();
    const baseline = JSON.parse(readFileSync('bench/baseline.json', 'utf8')) as Baseline;
    console.log(
      `${name}: ${r.soldiers} soldiers, tick mean ${r.mean.toFixed(2)} ms, p99 ${r.p99.toFixed(2)} ms, max ${r.max.toFixed(2)} ms`,
    );
    expect(r.soldiers).toBe(10_000);
    expect(r.mean, 'mean tick').toBeLessThan(baseline.ceilingTickMs);
    expect(r.p99, 'p99 tick against the 30 ms worst-case budget').toBeLessThan(30);
  });
});

describe('order spike (M3-T6)', () => {
  // The whole army ordered to one point in a single tick is the worst case for goal spreading
  // and field building. Review measured 339 ms for 1,000 squads with the O(k^2) spread.
  it('every squad ordered to one point at the 163-squad cap stays under 30 ms', () => {
    const measure = (): number => {
      const sim = createSim({ seed: 1, mapX: 768 * 256, mapZ: 768 * 256 });
      const mv = createMovement(OPEN_GRID, 16384);
      registerMovement(sim, mv);
      spawnGrid(sim, mv, 16_300, 768);
      for (let t = 0; t < 5; t++) stepSim(sim);
      const w = sim.world;
      for (let n = 0; n < w.squadOrderLen; n++) {
        giveOrder(
          w,
          w.squadOrder[n] as number,
          CommandType.Move,
          384 * 256,
          600 * 256,
          0xffff,
          false,
        );
      }
      let worst = 0;
      for (let t = 0; t < 10; t++) {
        const a = performance.now();
        stepSim(sim);
        worst = Math.max(worst, performance.now() - a);
      }
      return worst;
    };
    measure(); // warm-up
    const worst = measure();
    console.log(`order spike: worst tick ${worst.toFixed(2)} ms for 163 squads to one point`);
    expect(worst).toBeLessThan(30);
  });
});

describe('clash on the real combat sim (M5-T7)', () => {
  // docs/04 gate: all section 2 budgets met at the tier cap for the clash. The battle scenario
  // is the real targeting, damage and shell systems with 10,000 soldiers; the run covers the
  // march in, the contact and the grind.
  it('10,000 soldiers marching in and fighting stay inside the tick budget', () => {
    const size = OPEN_FIELD.cells * OPEN_FIELD.cellM;
    const run = (): { mean: number; fight: number; p99: number; max: number; lost: number } => {
      const sim = createSim({ seed: 1, mapX: size * 256, mapZ: size * 256 });
      const mv = createMovement(OPEN_GRID, 20_000);
      registerMovement(sim, mv);
      const info = setupBattle(sim, mv, OPEN_FIELD, 10_000, size);
      const times: number[] = [];
      const fightTimes: number[] = [];
      const start = sim.world.soldierCount;
      for (let t = 0; t < 2500; t++) {
        const a = performance.now();
        stepSim(sim);
        const ms = performance.now() - a;
        times.push(ms);
        if (sim.world.soldierCount < start * 0.98) fightTimes.push(ms);
      }
      expect(info.soldiers).toBeGreaterThan(9_900);
      const sorted = [...times].sort((x, y) => x - y);
      const avg = (a: number[]): number => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
      return {
        mean: avg(times),
        fight: avg(fightTimes),
        p99: sorted[Math.floor(sorted.length * 0.99)] as number,
        max: sorted[sorted.length - 1] as number,
        lost: start - sim.world.soldierCount,
      };
    };
    run(); // warm-up round
    const r = run();
    const baseline = JSON.parse(readFileSync('bench/baseline.json', 'utf8')) as Baseline;
    console.log(
      `clash: mean ${r.mean.toFixed(2)} ms, fighting ticks mean ${r.fight.toFixed(2)} ms, p99 ${r.p99.toFixed(2)} ms, max ${r.max.toFixed(2)} ms, ${r.lost} soldiers lost`,
    );
    expect(r.lost, 'the armies actually fought').toBeGreaterThan(100);
    expect(r.mean, 'mean tick').toBeLessThan(baseline.ceilingTickMs);
    expect(r.p99, 'p99 tick against the 30 ms worst-case budget').toBeLessThan(30);
  });
});
