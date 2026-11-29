import { Vector3 } from 'three';
import { linearColour, TEAM_COLOURS, TEAM_SRGB } from './materials/unitMaterial';

/**
 * Team colour palettes (M9-T6, docs/05 section 7). The default is the game's own look. The other
 * three change the two seats' colours to pairs that stay apart under the common kinds of colour
 * blindness: Okabe-Ito blue against orange (red-green safe), teal against vermillion (a pair that
 * also separates in blue-yellow blindness and by lightness), and a pale team against a deep one
 * (separated by lightness alone, for any kind). Banner sigils already give every player a shape,
 * so colour is never the only signal.
 */
export const TEAM_PALETTE_NAMES = [
  'default',
  'blue-orange',
  'teal-vermillion',
  'light-dark',
] as const;
export type TeamPaletteName = (typeof TEAM_PALETTE_NAMES)[number];

export function isTeamPaletteName(v: unknown): v is TeamPaletteName {
  return typeof v === 'string' && (TEAM_PALETTE_NAMES as readonly string[]).includes(v);
}

/** sRGB (0 to 1) of seats 0 and 1 per palette; other seats keep the default colours. */
const PAIRS: Record<Exclude<TeamPaletteName, 'default'>, readonly [Vector3, Vector3]> = {
  'blue-orange': [new Vector3(0.0, 0.447, 0.698), new Vector3(0.902, 0.624, 0.0)],
  'teal-vermillion': [new Vector3(0.0, 0.62, 0.66), new Vector3(0.85, 0.2, 0.1)],
  'light-dark': [new Vector3(0.93, 0.93, 0.88), new Vector3(0.2, 0.18, 0.52)],
};

let active: TeamPaletteName = 'default';

/** Applies a palette by rewriting the shared team colours in place: every shader that reads them sees it on the next frame. */
export function applyTeamPalette(name: TeamPaletteName): void {
  active = name;
  for (let seat = 0; seat < TEAM_COLOURS.length; seat++) {
    const pair = name === 'default' ? null : PAIRS[name];
    const srgb = (seat < 2 && pair ? pair[seat] : TEAM_SRGB[seat]) as Vector3;
    (TEAM_COLOURS[seat] as Vector3).copy(linearColour(srgb));
  }
}

export function activeTeamPalette(): TeamPaletteName {
  return active;
}

const hex = (v: Vector3): string => {
  const to = (x: number): string =>
    Math.round(Math.min(1, Math.max(0, x)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(v.x)}${to(v.y)}${to(v.z)}`;
};

/** The minimap's colours for the local player's squads and the opponent's. The default keeps the HUD's own friend and foe colours. */
export function minimapColours(
  local: number,
  fallback: { friend: string; foe: string },
): { friend: string; foe: string } {
  if (active === 'default') return fallback;
  const pair = PAIRS[active];
  const mine = local === 1 ? 1 : 0;
  return { friend: hex(pair[mine] as Vector3), foe: hex(pair[1 - mine] as Vector3) };
}
