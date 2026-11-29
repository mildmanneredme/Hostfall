import { describe, expect, it } from 'vitest';
import { runMatch } from './runMatch';

describe('headless match', () => {
  it('runs an AI-versus-AI match to the tick limit, deterministically and faster than real time', () => {
    const started = performance.now();
    const a = runMatch({ seed: 7, p1: 'normal', p2: 'normal', maxTicks: 1200 });
    const ms = performance.now() - started;
    const b = runMatch({ seed: 7, p1: 'normal', p2: 'normal', maxTicks: 1200 });
    expect(a.hash).toBe(b.hash);
    expect(a.curve).toEqual(b.curve);
    expect(a.ticks).toBeGreaterThan(0);
    // 120 s of game time must take well under 120 s of wall time.
    expect(ms).toBeLessThan(60_000);
    // Both sides spent their Flux on an army.
    const last = a.curve.at(-1);
    expect(last?.value[0]).toBeGreaterThan(0);
    expect(last?.value[1]).toBeGreaterThan(0);
  });

  it('a different seed can change the run (the seed reaches the sim)', () => {
    const a = runMatch({ seed: 1, p1: 'easy', p2: 'hard', maxTicks: 600 });
    const b = runMatch({ seed: 2, p1: 'easy', p2: 'hard', maxTicks: 600 });
    expect(a.curve.length).toBe(6);
    expect(a.hash).not.toBe(b.hash);
  });
});
