import { afterEach, describe, expect, it } from 'vitest';
import { TEAM_COLOURS } from './materials/unitMaterial';
import {
  activeTeamPalette,
  applyTeamPalette,
  minimapColours,
  TEAM_PALETTE_NAMES,
} from './teamPalette';

/** WCAG relative luminance of a linear colour. */
const luminance = (c: { x: number; y: number; z: number }): number =>
  0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z;

afterEach(() => applyTeamPalette('default'));

describe('team palettes', () => {
  it('rewrites the shared colours in place and restores the default', () => {
    const shared = TEAM_COLOURS[0];
    const before = shared?.clone();
    applyTeamPalette('blue-orange');
    expect(TEAM_COLOURS[0]).toBe(shared); // same object: shaders hold it by reference
    expect(shared?.equals(before as NonNullable<typeof before>)).toBe(false);
    expect(activeTeamPalette()).toBe('blue-orange');
    applyTeamPalette('default');
    expect(shared?.equals(before as NonNullable<typeof before>)).toBe(true);
  });

  it('keeps the two seats clearly apart in every palette', () => {
    for (const name of TEAM_PALETTE_NAMES) {
      applyTeamPalette(name);
      const a = TEAM_COLOURS[0]!;
      const b = TEAM_COLOURS[1]!;
      const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      expect(dist, name).toBeGreaterThan(0.25);
    }
  });

  it('the light-dark palette separates the seats by lightness alone', () => {
    applyTeamPalette('light-dark');
    const ratio =
      (Math.max(luminance(TEAM_COLOURS[0]!), luminance(TEAM_COLOURS[1]!)) + 0.05) /
      (Math.min(luminance(TEAM_COLOURS[0]!), luminance(TEAM_COLOURS[1]!)) + 0.05);
    expect(ratio).toBeGreaterThan(4.5);
  });

  it('colours the minimap from the palette, and leaves the default alone', () => {
    const fallback = { friend: '#111111', foe: '#222222' };
    expect(minimapColours(0, fallback)).toBe(fallback);
    applyTeamPalette('teal-vermillion');
    const mine = minimapColours(0, fallback);
    const swapped = minimapColours(1, fallback);
    expect(mine.friend).not.toBe(mine.foe);
    expect(swapped.friend).toBe(mine.foe);
    expect(swapped.foe).toBe(mine.friend);
  });
});
