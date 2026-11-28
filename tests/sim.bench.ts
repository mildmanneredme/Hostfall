import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim, stepSim } from '../src/sim/core';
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

describe('sim benchmark', () => {
  it('keeps the stress tick within the committed baseline', () => {
    const baseline = JSON.parse(readFileSync('bench/baseline.json', 'utf8')) as Baseline;
    const calibration = timeMs(calibrate);
    const run = timeMs(stress);
    const ratio = run / calibration;
    const tickMs = run / TICKS;
    const limit = baseline.ratio * (1 + baseline.tolerance);
    console.log(
      `calibration ${calibration.toFixed(2)} ms, stress ${run.toFixed(1)} ms ` +
        `(${tickMs.toFixed(3)} ms/tick), ratio ${ratio.toFixed(4)} ` +
        `(baseline ${baseline.ratio}, limit ${limit.toFixed(4)})`,
    );
    expect(tickMs, 'absolute ceiling').toBeLessThan(baseline.ceilingTickMs);
    expect(ratio, 'cost against the baseline').toBeLessThan(limit);
  });
});
