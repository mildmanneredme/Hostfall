// Headless AI-versus-AI match: `npm run match -- --p1 normal --p2 hard --seed 3 --max-ticks 6000`.
// Prints the result, duration and army-value curves. Levels are easy, normal or hard.
// `--shifts N` runs N matches with squad ids shifted 0..N-1 and tallies the winning seats (the
// seed does not change a match, so this is how seat fairness is measured).
// `--shift N` runs the single match with squad ids shifted by N (to replay one of the shifted runs).
// `--expect 0|1|2|none` (winner seat, draw, or no result) fails the run with a non-zero exit code
// when the result differs, so CI can use it.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const opts = {};
for (let i = 0; i < argv.length; i += 2) {
  const key = argv[i]?.replace(/^--/, '');
  const value = argv[i + 1];
  if (key === 'p1' || key === 'p2') opts[key] = value;
  else if (key === 'seed') opts.seed = Number(value);
  else if (key === 'max-ticks') opts.maxTicks = Number(value);
  else if (key === 'shifts') opts.shifts = Number(value);
  else if (key === 'shift') opts.shift = Number(value);
  else if (key === 'expect') opts.expect = value === 'none' ? -1 : Number(value);
  else {
    console.error(
      `Unknown option ${argv[i]}. Use --p1, --p2, --seed, --max-ticks, --expect, --shifts, --shift.`,
    );
    process.exit(2);
  }
}
for (const p of [opts.p1, opts.p2]) {
  if (p !== undefined && !['easy', 'normal', 'hard'].includes(p)) {
    console.error(`Level must be easy, normal or hard, not ${p}.`);
    process.exit(2);
  }
}
const run = spawnSync(
  process.execPath,
  [resolve(root, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'vitest.match.config.ts'],
  { cwd: root, stdio: 'inherit', env: { ...process.env, MATCH_ARGS: JSON.stringify(opts) } },
);
process.exit(run.status ?? 1);
