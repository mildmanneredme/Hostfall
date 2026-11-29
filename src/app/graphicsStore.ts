import { isQualityName, type QualityName } from '../render/quality';
import type { KeyValueStorage } from '../input/settings';

/**
 * The player's graphics choices (M9-T2): a fixed quality preset or Auto (the governor), and the
 * frame-rate cap. Both are optional: no stored value means "decide for this device".
 */
export interface GraphicsChoice {
  /** null: Auto. */
  readonly quality: QualityName | null;
  /** true: draw at the display rate; false: cap at 30; null: the device's default. */
  readonly fps60: boolean | null;
}

export const GRAPHICS_KEY = 'hostfall.graphics';
export const DEFAULT_GRAPHICS: GraphicsChoice = { quality: null, fps60: null };

export function loadGraphics(storage?: KeyValueStorage): GraphicsChoice {
  try {
    const raw = storage?.getItem(GRAPHICS_KEY);
    if (!raw) return DEFAULT_GRAPHICS;
    const r = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof r !== 'object' || r === null) return DEFAULT_GRAPHICS;
    const q = r['quality'];
    return {
      quality: typeof q === 'string' && isQualityName(q) ? q : null,
      fps60: typeof r['fps60'] === 'boolean' ? r['fps60'] : null,
    };
  } catch {
    return DEFAULT_GRAPHICS;
  }
}

export function saveGraphics(choice: GraphicsChoice, storage?: KeyValueStorage): void {
  try {
    storage?.setItem(GRAPHICS_KEY, JSON.stringify(choice));
  } catch {
    // storage unavailable: the choice holds for this session only
  }
}
