import { readFileSync } from 'node:fs';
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
import { setupStress, stressCommands } from '../src/sim/scenarios/stress';

/**
 * Sim benchmark gate (performance doc, automated gates). The stress run at 10,000 soldiers
 * for 600 ticks is timed, divided by a fixed calibration loop (which cancels most of the
 * difference between machines) and compared with `bench/baseline.json`. It fails when the
 * ratio is more than `tolerance` above the baseline, or the mean tick is over the ceiling.
 * Update the baseline only in a PR that says why.
 */

const TICKS = 600;
const RUNS = 15;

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
  const sim = createSim({ seed: 1, mapX: 400 * 256, mapZ: 400 * 256 });
  setupStress(sim, 10_000, 400);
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
  for (let i = 0; i < 4; i++) {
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
    const limit = baseline.ratio * (1 + baseline.tolerance);
    console.log(
      `calibration ${calibrationMs.toFixed(2)} ms, stress ${stressMs.toFixed(1)} ms ` +
        `(${tickMs.toFixed(3)} ms/tick), ratio ${ratio.toFixed(4)} ` +
        `(baseline ${baseline.ratio}, limit ${limit.toFixed(4)})`,
    );
    expect(tickMs, 'absolute ceiling').toBeLessThan(baseline.ceilingTickMs);
    expect(ratio, 'cost against the baseline').toBeLessThan(limit);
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
