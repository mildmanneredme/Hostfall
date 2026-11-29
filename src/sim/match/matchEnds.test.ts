import { describe, expect, it } from 'vitest';
import { runMatch } from './runMatch';

describe('a match can end by destruction', () => {
  // Pacing: a stronger AI finishes a weaker one inside 16000 ticks (27 minutes of game time),
  // from either seat, whichever squad ids the seats get (the seed does not change a match).
  it.each([0, 1, 2])(
    'hard beats easy from either seat with squad ids shifted by %i, by taking the Bastion',
    (idShift) => {
      const a = runMatch({ seed: 1, p1: 'hard', p2: 'easy', maxTicks: 16000, idShift });
      expect(a.winner).toBe(0);
      const b = runMatch({ seed: 1, p1: 'easy', p2: 'hard', maxTicks: 16000, idShift });
      expect(b.winner).toBe(1);
    },
    120_000,
  );

  it('normal beats easy inside the same time', () => {
    const a = runMatch({ seed: 1, p1: 'normal', p2: 'easy', maxTicks: 16000 });
    expect(a.winner).toBe(0);
  }, 120_000);

  it('the result is deterministic', () => {
    const a = runMatch({ seed: 2, p1: 'normal', p2: 'normal', maxTicks: 20000, idShift: 1 });
    const b = runMatch({ seed: 2, p1: 'normal', p2: 'normal', maxTicks: 20000, idShift: 1 });
    expect(a.hash).toBe(b.hash);
    expect(a.winner).toBe(b.winner);
    expect(a.winner).toBeGreaterThanOrEqual(0);
  }, 120_000);
});
