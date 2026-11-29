import { isTeamPaletteName, type TeamPaletteName } from '../render/teamPalette';
import type { KeyValueStorage } from '../input/settings';

/**
 * The player's accessibility choices (M9-T6, docs/05 section 7): a colour-blind-safe team palette,
 * the size of the HUD, and reduced motion. Reduced motion follows the operating system's setting
 * until the player chooses.
 */
export const UI_SCALES = [0.8, 1, 1.2, 1.4] as const;
export type UiScale = (typeof UI_SCALES)[number];
export type MotionChoice = 'auto' | 'reduced' | 'full';

export interface AccessibilityChoice {
  readonly palette: TeamPaletteName;
  readonly uiScale: UiScale;
  readonly motion: MotionChoice;
}

export const ACCESSIBILITY_KEY = 'hostfall.accessibility';
export const DEFAULT_ACCESSIBILITY: AccessibilityChoice = {
  palette: 'default',
  uiScale: 1,
  motion: 'auto',
};

export function isUiScale(v: unknown): v is UiScale {
  return typeof v === 'number' && (UI_SCALES as readonly number[]).includes(v);
}
export function isMotionChoice(v: unknown): v is MotionChoice {
  return v === 'auto' || v === 'reduced' || v === 'full';
}

export function loadAccessibility(storage?: KeyValueStorage): AccessibilityChoice {
  try {
    const raw = storage?.getItem(ACCESSIBILITY_KEY);
    if (!raw) return DEFAULT_ACCESSIBILITY;
    const r = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof r !== 'object' || r === null) return DEFAULT_ACCESSIBILITY;
    return {
      palette: isTeamPaletteName(r['palette']) ? r['palette'] : DEFAULT_ACCESSIBILITY.palette,
      uiScale: isUiScale(r['uiScale']) ? r['uiScale'] : DEFAULT_ACCESSIBILITY.uiScale,
      motion: isMotionChoice(r['motion']) ? r['motion'] : DEFAULT_ACCESSIBILITY.motion,
    };
  } catch {
    return DEFAULT_ACCESSIBILITY;
  }
}

export function saveAccessibility(choice: AccessibilityChoice, storage?: KeyValueStorage): void {
  try {
    storage?.setItem(ACCESSIBILITY_KEY, JSON.stringify(choice));
  } catch {
    // storage unavailable: the choice holds for this session only
  }
}

/** Whether ambient motion is held still: the player's choice, else the operating system's. */
export function motionReduced(choice: MotionChoice, osPrefersReduced: boolean): boolean {
  return choice === 'reduced' || (choice === 'auto' && osPrefersReduced);
}
