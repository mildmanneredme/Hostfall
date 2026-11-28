import { describe, expect, it } from 'vitest';
import { TEST_UNITS, validateUnitDefs, type UnitDef } from './units';

const base = TEST_UNITS[0]!;
const art = TEST_UNITS[2]!;
const bad = (patch: Partial<UnitDef>): string[] => validateUnitDefs([{ ...base, ...patch }]);

describe('unit data', () => {
  it('ships four valid neutral units covering melee, ranged, artillery and heavy', () => {
    expect(validateUnitDefs(TEST_UNITS)).toEqual([]);
    expect(TEST_UNITS.map((u) => u.weapon.kind)).toEqual(['melee', 'ranged', 'artillery', 'melee']);
    expect(TEST_UNITS.some((u) => u.armour === 'massive')).toBe(true);
  });

  it('names the unit and field for each kind of mistake', () => {
    expect(bad({ squadSize: 0 })).toEqual([
      'test.guard: squadSize must be an integer in 1..60, got 0',
    ]);
    expect(bad({ squadSize: 61 })[0]).toContain('squadSize');
    expect(bad({ hp: 1.5 })[0]).toContain('test.guard: hp must be an integer');
    expect(bad({ hp: 32_768 })[0]).toContain('test.guard: hp must be');
    expect(bad({ armour: 'steel' as never })).toEqual(['test.guard: unknown armour "steel"']);
    expect(bad({ id: 'Guard' })[0]).toContain('faction.name');
    expect(bad({ id: 'other.guard' })[0]).toContain('prefix');
    expect(bad({ formations: [] })).toEqual(['test.guard: formations must not be empty']);
    expect(bad({ formations: ['line', 'line'] })).toEqual(['test.guard: duplicate formation']);
    expect(bad({ abilities: ['a', 'b', 'c'] })[0]).toContain('at most 2 abilities');
    expect(bad({ render: { mesh: 'x', anims: ['idle'] } })[0]).toContain('idle and die');
  });

  it('checks weapons', () => {
    expect(bad({ weapon: { ...base.weapon, damage: 0 } })[0]).toContain('weapon.damage');
    expect(bad({ weapon: { ...base.weapon, cooldownTicks: 0 } })[0]).toContain('cooldownTicks');
    expect(bad({ weapon: { ...base.weapon, range: 1024 } })[0]).toContain('over 3 m');
    expect(bad({ weapon: { ...base.weapon, type: 'laser' as never } })[0]).toContain('damage type');
    expect(bad({ weapon: { ...base.weapon, radius: 512 } })[0]).toContain('only artillery');
    const rest: Record<string, unknown> = { ...art.weapon };
    delete rest.minRange;
    const noMin = { ...art, weapon: rest as unknown as UnitDef['weapon'] };
    expect(validateUnitDefs([noMin])[0]).toContain('weapon.minRange');
    const minOver = { ...art, weapon: { ...art.weapon, minRange: art.weapon.range } };
    expect(validateUnitDefs([minOver])[0]).toContain('weapon.minRange');
  });

  it('rejects duplicate ids and unresolved abilities', () => {
    expect(validateUnitDefs([base, base])).toEqual(['test.guard: duplicate id']);
    expect(validateUnitDefs([{ ...base, abilities: ['test.brace'] }], new Set())).toEqual([
      'test.guard: ability "test.brace" does not resolve',
    ]);
    expect(
      validateUnitDefs([{ ...base, abilities: ['test.brace'] }], new Set(['test.brace'])),
    ).toEqual([]);
  });
});
