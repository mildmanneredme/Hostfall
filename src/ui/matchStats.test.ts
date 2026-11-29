import { describe, expect, it } from 'vitest';
import { formatDuration, latchSummary, matchSummary, resultTitle } from './matchStats';

describe('result screen statistics', () => {
  it('formats game time from ticks', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(599)).toBe('0:59');
    expect(formatDuration(600)).toBe('1:00');
    expect(formatDuration(36_125)).toBe('60:12');
    expect(formatDuration(-5)).toBe('0:00');
  });

  it('summarises the army and Flux of both sides, zero when a side is missing', () => {
    expect(matchSummary(1200, { flux: [10, 20], cpUsed: [30, 40] })).toEqual({
      seat: 0,
      time: '2:00',
      army: [30, 40],
      flux: [10, 20],
    });
    expect(matchSummary(0, { flux: [], cpUsed: [] }).army).toEqual([0, 0]);
  });

  it('names the result from the player seat', () => {
    expect(resultTitle(0)).toBe('Victory');
    expect(resultTitle(1)).toBe('Defeat');
    expect(resultTitle(2)).toBe('Draw');
  });

  it('reads both from the local seat, so the second seat sees itself in the You column', () => {
    expect(matchSummary(0, { flux: [10, 20], cpUsed: [30, 40] }, 1)).toMatchObject({
      seat: 1,
      army: [40, 30],
      flux: [20, 10],
    });
    expect(resultTitle(1, 1)).toBe('Victory');
    expect(resultTitle(0, 1)).toBe('Defeat');
    expect(resultTitle(2, 1)).toBe('Draw');
  });

  it('takes the statistics once, when the winner first appears, and keeps them', () => {
    const eco = (f: number) => ({ flux: [f, f], cpUsed: [f, f] });
    expect(latchSummary(null, -1, 100, eco(5))).toBeNull();
    const first = latchSummary(null, 0, 600, eco(7));
    expect(first?.time).toBe('1:00');
    // Later snapshots (the sim keeps running) must not change it.
    expect(latchSummary(first, 0, 9000, eco(99))).toBe(first);
  });
});
