import { describe, expect, it } from 'vitest';
import { healthBand } from './SquadPanel';

describe('healthBand', () => {
  it('maps health to colour bands', () => {
    expect(healthBand(1)).toBe('ok');
    expect(healthBand(0.65)).toBe('ok');
    expect(healthBand(0.64)).toBe('warn');
    expect(healthBand(0.35)).toBe('warn');
    expect(healthBand(0.34)).toBe('danger');
    expect(healthBand(0)).toBe('danger');
  });
});
