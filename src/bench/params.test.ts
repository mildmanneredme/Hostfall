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

describe('faction parameters', () => {
  it('defaults to Compact for both armies, one name serves both, two name each', () => {
    expect(parseBenchParams('').factions).toEqual(['compact', 'compact']);
    expect(parseBenchParams('?factions=skein').factions).toEqual(['skein', 'skein']);
    expect(parseBenchParams('?factions=skein,kilnborn').factions).toEqual(['skein', 'kilnborn']);
    expect(parseBenchParams('?factions=nope').factions).toEqual(['compact', 'compact']);
  });

  it('draws teams in colour unless neutral=1', () => {
    expect(parseBenchParams('').neutral).toBe(false);
    expect(parseBenchParams('?neutral=1').neutral).toBe(true);
  });
});
