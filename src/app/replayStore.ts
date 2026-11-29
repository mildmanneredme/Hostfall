import type { Replay } from '../sim/core/replay';

/**
 * Saved matches (M8-T5): the last few finished sandbox matches, kept in local storage so the
 * main menu can play them back. A replay is the match's settings plus its command log, so it is
 * small; playing it re-runs the sim, which is deterministic. Every storage call can fail (private
 * windows, a full quota), so nothing here throws and the game works without it.
 */

export const REPLAY_KEY = 'hostfall.replays';
/** How many matches are kept; the oldest goes first. */
export const MAX_REPLAYS = 5;

/** The settings a match must be re-run with. */
export interface ReplaySetup {
  readonly seed: number;
  readonly soldiers: number;
  readonly mapId: string;
  readonly difficulty: 'easy' | 'normal' | 'hard';
  readonly aiSeat: number;
}

export interface SavedReplay {
  readonly id: string;
  /** Milliseconds since the epoch, for the list. */
  readonly savedAt: number;
  /** 0 or 1 the winning seat, 2 a draw. */
  readonly winner: number;
  /** The seat the player had. */
  readonly seat: number;
  readonly setup: ReplaySetup;
  readonly replay: Replay;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const isSaved = (v: unknown): v is SavedReplay => {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Partial<SavedReplay>;
  return (
    typeof r.id === 'string' &&
    typeof r.winner === 'number' &&
    typeof r.setup === 'object' &&
    r.setup !== null &&
    typeof r.replay === 'object' &&
    r.replay !== null &&
    Array.isArray(r.replay.commands)
  );
};

/** The saved matches, newest first; an empty list when storage is missing or holds junk. */
export function loadReplays(store: Store | null = defaultStore()): SavedReplay[] {
  if (!store) return [];
  try {
    const raw = store.getItem(REPLAY_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isSaved) : [];
  } catch {
    return [];
  }
}

/** Adds a match at the front, drops the oldest beyond {@link MAX_REPLAYS}; false when it could not be saved. */
export function saveReplay(entry: SavedReplay, store: Store | null = defaultStore()): boolean {
  if (!store) return false;
  const next = [entry, ...loadReplays(store).filter((r) => r.id !== entry.id)].slice(
    0,
    MAX_REPLAYS,
  );
  try {
    store.setItem(REPLAY_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function findReplay(id: string, store: Store | null = defaultStore()): SavedReplay | null {
  return loadReplays(store).find((r) => r.id === id) ?? null;
}
