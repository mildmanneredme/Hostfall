import { expect, it } from 'vitest';
import type { Difficulty } from '../src/sim/ai';
import { runMatch } from '../src/sim/match/runMatch';

/** The body of `npm run match`: reads its options from MATCH_ARGS (set by scripts/match.mjs). */
const args = JSON.parse(process.env.MATCH_ARGS ?? '{}') as {
  p1?: Difficulty;
  p2?: Difficulty;
  seed?: number;
  maxTicks?: number;
  /** Winner seat, 2 for a draw, -1 for no result: the run fails when the result differs. */
  expect?: number;
  /** Run this many matches with squad ids shifted 0..n-1 and tally the winning seats. */
  shifts?: number;
  /** Squad-id shift of the single match. */
  shift?: number;
};

it('fairness', () => {
  if (args.shifts === undefined) return;
  const p1 = args.p1 ?? 'normal';
  const p2 = args.p2 ?? 'normal';
  const maxTicks = args.maxTicks ?? 45_000;
  const tally = [0, 0, 0, 0]; // seat 0, seat 1, draw, no result
  const ticks: number[] = [];
  for (let s = 0; s < args.shifts; s++) {
    const r = runMatch({ seed: 1, p1, p2, maxTicks, idShift: s });
    tally[r.winner < 0 ? 3 : r.winner] = (tally[r.winner < 0 ? 3 : r.winner] as number) + 1;
    ticks.push(r.ticks);
  }
  process.stdout.write(
    `\nfairness p1=${p1} p2=${p2} shifts=${args.shifts}: seat 0 ${tally[0]}, seat 1 ${tally[1]}, ` +
      `draw ${tally[2]}, no result ${tally[3]}; ticks ${ticks.join(' ')}\n`,
  );
});

it('match', () => {
  if (args.shifts !== undefined) return;
  const p1 = args.p1 ?? 'normal';
  const p2 = args.p2 ?? 'normal';
  const seed = args.seed ?? 1;
  const maxTicks = args.maxTicks ?? 12_000;
  const started = performance.now();
  const r = runMatch({ seed, p1, p2, maxTicks, idShift: args.shift ?? 0 });
  const ms = performance.now() - started;
  const out = process.stdout;
  const result =
    r.winner === 2 ? 'draw' : r.winner < 0 ? 'no result (tick limit)' : `seat ${r.winner} wins`;
  out.write(`\nmatch p1=${p1} p2=${p2} seed=${seed}\n`);
  out.write(
    `result: ${result} after ${r.ticks} ticks (${(r.ticks / 10).toFixed(0)} s game time)\n`,
  );
  out.write(
    `wall time: ${(ms / 1000).toFixed(2)} s, ${(r.ticks / 10 / (ms / 1000)).toFixed(1)}x real time\n`,
  );
  out.write(`final hash: ${r.hash >>> 0}\n`);
  out.write('army value (Flux) every 20 s: seat 0 | seat 1\n');
  for (let i = 0; i < r.curve.length; i++) {
    if (i % 2 !== 1) continue;
    const c = r.curve[i]!;
    out.write(`  t=${String(c.tick / 10).padStart(5)} s  ${c.value[0]} | ${c.value[1]}\n`);
  }
  if (args.expect !== undefined) expect(r.winner).toBe(args.expect);
});
