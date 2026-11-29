import { describe, expect, it } from 'vitest';
import { AbilityBit } from '../../sim/snapshot';
import { abilityButtons } from './abilityState';
import type { AbilityName, SquadInfo } from './hudState';

const squad = (id: number, abilities?: (AbilityName | null)[]): SquadInfo => ({
  id,
  name: `Squad ${id}`,
  count: 10,
  maxCount: 10,
  health: 1,
  morale: null,
  ...(abilities ? { abilities } : {}),
});

describe('abilityButtons', () => {
  it('shows nothing for squads without abilities', () => {
    expect(abilityButtons([squad(1), squad(2, [null, null])], [])).toEqual([]);
  });

  it('brace is pressed only when every selected squad is braced', () => {
    const a = squad(1, ['brace']);
    const b = squad(2, ['brace']);
    expect(abilityButtons([a, b], [1, AbilityBit.Braced])[0]?.pressed).toBe(false);
    expect(abilityButtons([a, b], [1, AbilityBit.Braced, 2, AbilityBit.Braced])[0]?.pressed).toBe(
      true,
    );
  });

  it('ignores enemy squads in the pairs', () => {
    const out = abilityButtons([squad(1, ['brace'])], [9, AbilityBit.Braced]);
    expect(out[0]?.pressed).toBe(false);
  });

  it('volley is live only when ready and not already loaded', () => {
    const s = squad(1, ['volley']);
    expect(abilityButtons([s], [1, 0])[0]).toMatchObject({ enabled: false, label: 'Volley' });
    expect(abilityButtons([s], [1, AbilityBit.VolleyReady])[0]).toMatchObject({ enabled: true });
    expect(
      abilityButtons([s], [1, AbilityBit.VolleyReady | AbilityBit.VolleyLoaded])[0],
    ).toMatchObject({ enabled: false, pressed: true, label: 'Volley loaded' });
  });

  it('deploy reads Deploy while packed and Pack once deployed', () => {
    const s = squad(1, ['deploy']);
    expect(abilityButtons([s], [1, AbilityBit.Packed])[0]?.label).toBe('Deploy');
    expect(abilityButtons([s], [1, 0])[0]?.label).toBe('Pack');
  });

  it('a mixed selection gets one button per slot, generic when squads disagree', () => {
    const out = abilityButtons([squad(1, ['brace']), squad(2, ['volley'])], []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ slot: 0, label: 'Ability', pressed: null, enabled: true });
    const two = abilityButtons([squad(1, ['brace', 'volley'])], []);
    expect(two.map((b) => b.slot)).toEqual([0, 1]);
  });
});
