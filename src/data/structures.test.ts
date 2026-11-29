import { describe, expect, it } from 'vitest';
import { TEST_STRUCTURES, validateStructureDefs } from './structures';

describe('structure data', () => {
  it('the test structures are sound', () => {
    expect(validateStructureDefs(TEST_STRUCTURES)).toEqual([]);
  });

  it('flags duplicates, bad ids and out-of-range numbers', () => {
    const a = TEST_STRUCTURES[0]!;
    const bad = [
      a,
      a,
      { ...a, id: 'other.keep' },
      { ...a, id: 'test.big', hp: 99_999 },
      { ...a, id: 'test.free', buildTicks: 0 },
      { ...a, id: 'test.tiny', radius: 10 },
      { ...a, id: 'test.dear', cost: -1 },
    ];
    const problems = validateStructureDefs(bad).join('\n');
    expect(problems).toMatch(/duplicate/);
    expect(problems).toMatch(/must start with its faction/);
    expect(problems).toMatch(/hp out of range/);
    expect(problems).toMatch(/buildTicks out of range/);
    expect(problems).toMatch(/radius out of range/);
    expect(problems).toMatch(/cost out of range/);
  });
});
