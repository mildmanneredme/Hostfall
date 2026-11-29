import { describe, expect, it } from 'vitest';
import { runMatch } from './runMatch';

describe('a match can end by destruction', () => {
  it('hard beats easy from either seat, by taking the other side’s Bastion', () => {
    const a = runMatch({ seed: 1, p1: 'hard', p2: 'easy', maxTicks: 30000 });
    expect(a.winner).toBe(0);
    expect(a.ticks).toBeLessThan(30000);
    const b = runMatch({ seed: 1, p1: 'easy', p2: 'hard', maxTicks: 40000 });
    expect(b.winner).toBe(1);
  }, 120_000);

  it('the result is deterministic', () => {
    const a = runMatch({ seed: 2, p1: 'normal', p2: 'normal', maxTicks: 20000 });
    const b = runMatch({ seed: 2, p1: 'normal', p2: 'normal', maxTicks: 20000 });
    expect(a.hash).toBe(b.hash);
    expect(a.winner).toBe(b.winner);
    expect(a.winner).toBeGreaterThanOrEqual(0);
  }, 120_000);
});
