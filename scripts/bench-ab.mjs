// Runs the sim benchmark against the base commit on the same runner (docs/04, automated gates).
//
// The calibration loop cancels most of a machine's speed but not all of it (the stress run is
// memory bound), so a ratio committed from one CPU type can sit 25% off on another. Timing the
// base commit here, on the same machine moments before, removes that. Even on one machine the
// stress ratio of identical code varies by about 15% between processes, so each side is timed
// in RUNS separate processes and the medians are compared, at TOLERANCE.
//
// Usage: BASE_SHA=<sha> node scripts/bench-ab.mjs. Then the full benchmark (`npm run bench`)
// runs, which holds the committed-baseline gate (bench/baseline.json, 35%) and the other gates.
// With no BASE_SHA, or if the base cannot be timed (it fails to build, or the benchmark needs an
// API the base lacks), only that committed gate applies.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const sha = process.env.BASE_SHA;
const RUNS = 3;
const TOLERANCE = 0.2;

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Times the stress benchmark in `RUNS` separate processes inside `cwd`; returns the ratios. */
function sample(cwd, label) {
  const dir = mkdtempSync(join(tmpdir(), 'hostfall-bench-'));
  const ratios = [];
  for (let i = 0; i < RUNS; i++) {
    const out = join(dir, `${i}.json`);
    spawnSync('npx', ['vitest', 'run', '--config', 'vitest.bench.config.ts', '-t', 'stress tick'], {
      cwd,
      stdio: 'ignore',
      env: { ...process.env, BENCH_OUT: out },
    });
    if (existsSync(out)) ratios.push(JSON.parse(readFileSync(out, 'utf8')).ratio);
  }
  rmSync(dir, { recursive: true, force: true });
  console.log(`bench-ab: ${label} stress ratios ${ratios.map((r) => r.toFixed(1)).join(', ')}`);
  return ratios;
}

function timeBase() {
  if (!sha) return undefined;
  const dir = mkdtempSync(join(tmpdir(), 'hostfall-base-'));
  try {
    execFileSync('git', ['fetch', '--depth=1', 'origin', sha], { cwd: root, stdio: 'ignore' });
  } catch {
    // The commit may already be local.
  }
  const tree = join(dir, 'tree');
  try {
    execFileSync('git', ['worktree', 'add', '--detach', tree, sha], { cwd: root, stdio: 'ignore' });
    symlinkSync(join(root, 'node_modules'), join(tree, 'node_modules'), 'dir');
    // The head's benchmark file times the base's sim, so both run the same harness.
    for (const f of ['tests/sim.bench.ts', 'vitest.bench.config.ts', 'bench/baseline.json'])
      copyFileSync(join(root, f), join(tree, f));
    const ratios = sample(tree, `base ${sha.slice(0, 7)}`);
    return ratios.length === RUNS ? ratios : undefined;
  } catch (e) {
    console.log(`bench-ab: could not time the base commit (${e.message})`);
    return undefined;
  } finally {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: root, stdio: 'ignore' });
    } catch {
      // Best effort.
    }
  }
}

let failed = false;
const base = timeBase();
if (base) {
  const head = sample(root, 'head');
  if (head.length === RUNS) {
    const b = median(base);
    const h = median(head);
    const limit = b * (1 + TOLERANCE);
    console.log(
      `bench-ab: median ratio head ${h.toFixed(1)} vs base ${b.toFixed(1)} (limit ${limit.toFixed(1)})`,
    );
    if (h > limit) {
      console.error(
        'bench-ab: FAIL, the stress tick is more than 20% costlier than the base commit',
      );
      failed = true;
    }
  }
} else {
  console.log('bench-ab: no base timing, only the committed baseline applies');
}
const res = spawnSync('npm', ['run', 'bench'], { cwd: root, stdio: 'inherit' });
process.exit(failed ? 1 : (res.status ?? 1));
