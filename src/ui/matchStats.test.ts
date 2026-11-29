import { describe, expect, it } from 'vitest';
import { formatDuration, matchSummary, resultTitle } from './matchStats';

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
});
