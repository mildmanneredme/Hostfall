// Runs the sim benchmark against the base commit on the same runner (docs/04, automated gates).
//
// The calibration loop cancels most of a machine's speed but not all of it (the stress run is
// memory bound), so a ratio committed from one CPU type can sit 25% off on another. Timing the
// base commit here, on the same machine moments before, removes that, so the gate can be 15%.
//
// Usage: BASE_SHA=<sha> node scripts/bench-ab.mjs. With no BASE_SHA, or if the base cannot be
// timed (it fails to build, or the benchmark needs an API the base lacks), this falls back to
// the committed baseline (bench/baseline.json, 35%).
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const sha = process.env.BASE_SHA;
const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { stdio: 'inherit', cwd: root, shell: false, ...opts });

function timeBase() {
  if (!sha) return undefined;
  const dir = mkdtempSync(join(tmpdir(), 'hostfall-base-'));
  const out = join(dir, 'base.json');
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
    console.log(`bench-ab: timing the base commit ${sha.slice(0, 7)} on this runner`);
    spawnSync('npx', ['vitest', 'run', '--config', 'vitest.bench.config.ts', '-t', 'stress tick'], {
      cwd: tree,
      stdio: 'inherit',
      env: { ...process.env, BENCH_OUT: out },
    });
  } catch (e) {
    console.log(`bench-ab: could not time the base commit (${e.message})`);
  } finally {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: root, stdio: 'ignore' });
    } catch {
      // Best effort.
    }
  }
  return existsSync(out) ? out : undefined;
}

const baseJson = timeBase();
if (baseJson)
  console.log(
    `bench-ab: gating against the base commit on this runner: ${readFileSync(baseJson, 'utf8')}`,
  );
if (!baseJson) console.log('bench-ab: no base timing, using the committed baseline');
const res = run('npm', ['run', 'bench'], {
  env: { ...process.env, ...(baseJson ? { BENCH_BASE_JSON: baseJson } : {}) },
});
if (baseJson) rmSync(baseJson, { force: true });
process.exit(res.status ?? 1);
