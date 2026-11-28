import type { BindingOverrides, Bindings } from './bindings';

/**
 * Player settings that live in the browser (M4-T5): the key remaps, and the two input options
 * that are off until the player turns them on. Storage can be missing or throw (private
 * windows, blocked site data), so every access is guarded and the game plays without it.
 */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface InputSettings {
  /** Pan the camera when the mouse is at a screen edge. */
  edgeScroll: boolean;
  /** Short vibration when an order is given, where the Vibration API exists. */
  haptics: boolean;
}

export const DEFAULT_SETTINGS: Readonly<InputSettings> = { edgeScroll: false, haptics: false };

export const SETTINGS_KEY = 'hostfall.input.settings';
export const BINDINGS_KEY = 'hostfall.input.bindings';

function read(storage: KeyValueStorage | undefined, key: string): unknown {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

function write(storage: KeyValueStorage | undefined, key: string, value: unknown): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is a convenience; losing a write must never break input.
  }
}

export function loadSettings(storage?: KeyValueStorage): InputSettings {
  const raw = read(storage, SETTINGS_KEY);
  const out = { ...DEFAULT_SETTINGS };
  if (typeof raw === 'object' && raw !== null) {
    const r = raw as Record<string, unknown>;
    if (typeof r['edgeScroll'] === 'boolean') out.edgeScroll = r['edgeScroll'];
    if (typeof r['haptics'] === 'boolean') out.haptics = r['haptics'];
  }
  return out;
}

export function saveSettings(settings: InputSettings, storage?: KeyValueStorage): void {
  write(storage, SETTINGS_KEY, settings);
}

/** Applies stored key remaps to `bindings`. */
export function loadBindings(bindings: Bindings, storage?: KeyValueStorage): void {
  bindings.load(read(storage, BINDINGS_KEY));
}

export function saveBindings(bindings: Bindings, storage?: KeyValueStorage): void {
  const overrides: BindingOverrides = bindings.overrides();
  write(storage, BINDINGS_KEY, overrides);
}

/** The browser's localStorage when it can be used, else undefined. */
export function browserStorage(): KeyValueStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
