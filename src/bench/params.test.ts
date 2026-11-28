import { describe, expect, it } from 'vitest';
import { parseBenchParams } from './params';

describe('vista parameters', () => {
  it('accepts the vista scene, every zoom stop and a frozen time', () => {
    const p = parseBenchParams('?scene=vista&zoom=strategic&time=5');
    expect(p).toMatchObject({ scene: 'vista', zoom: 'strategic', time: 5 });
    expect(parseBenchParams('?zoom=close').zoom).toBe('close');
  });

  it('leaves time undefined unless asked, so animation runs on the real clock', () => {
    expect(parseBenchParams('').time).toBeUndefined();
    expect(parseBenchParams('?time=-3').time).toBe(0);
  });
});
