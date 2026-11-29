import { describe, expect, it } from 'vitest';
import {
  ACCESSIBILITY_KEY,
  DEFAULT_ACCESSIBILITY,
  loadAccessibility,
  motionReduced,
  saveAccessibility,
} from './accessibilityStore';

function memory(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(ACCESSIBILITY_KEY, initial);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('accessibility store', () => {
  it('defaults when nothing or junk is stored', () => {
    expect(loadAccessibility(undefined)).toEqual(DEFAULT_ACCESSIBILITY);
    expect(loadAccessibility(memory())).toEqual(DEFAULT_ACCESSIBILITY);
    expect(loadAccessibility(memory('not json'))).toEqual(DEFAULT_ACCESSIBILITY);
    expect(loadAccessibility(memory('42'))).toEqual(DEFAULT_ACCESSIBILITY);
  });

  it('round-trips valid choices and replaces invalid fields one by one', () => {
    const s = memory();
    saveAccessibility({ palette: 'blue-orange', uiScale: 1.4, motion: 'reduced' }, s);
    expect(loadAccessibility(s)).toEqual({
      palette: 'blue-orange',
      uiScale: 1.4,
      motion: 'reduced',
    });
    const mixed = memory(JSON.stringify({ palette: 'rainbow', uiScale: 1.4, motion: 'sometimes' }));
    expect(loadAccessibility(mixed)).toEqual({ ...DEFAULT_ACCESSIBILITY, uiScale: 1.4 });
    // A scale outside the range the doc allows (80 to 140 %) is not accepted.
    expect(loadAccessibility(memory(JSON.stringify({ uiScale: 3 }))).uiScale).toBe(1);
  });

  it('follows the operating system until the player chooses', () => {
    expect(motionReduced('auto', true)).toBe(true);
    expect(motionReduced('auto', false)).toBe(false);
    expect(motionReduced('reduced', false)).toBe(true);
    expect(motionReduced('full', true)).toBe(false);
  });
});
