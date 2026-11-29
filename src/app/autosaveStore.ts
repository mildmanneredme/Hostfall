import type { Replay } from '../sim/core/replay';
import type { ReplaySetup } from './replayStore';

/**
 * Crash-safe autosave of the match in progress (M9-T5). The worker sends the growing command log
 * about every ten seconds of game time and whenever the match pauses (which is also what hiding
 * the tab does); the page keeps the latest whole log here. Resuming re-runs it, which is exact
 * because the sim is deterministic. One slot: starting another match replaces it, and a finished
 * match clears it (the finished match is kept as a replay instead). Every storage call can fail,
 * so nothing here throws.
 */

export const AUTOSAVE_KEY = 'hostfall.autosave';

export interface AutosavedMatch {
  /** Milliseconds since the epoch, for the menu. */
  readonly savedAt: number;
  readonly seat: number;
  readonly setup: ReplaySetup;
  /** The match so far: its log runs to `replay.ticks`. */
  readonly replay: Replay;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const isAutosaved = (v: unknown): v is AutosavedMatch => {
  if (typeof v !== 'object' || v === null) return false;
  const a = v as Partial<AutosavedMatch>;
  const r = a.replay;
  return (
    typeof a.savedAt === 'number' &&
    typeof a.seat === 'number' &&
    typeof a.setup === 'object' &&
    a.setup !== null &&
    typeof r === 'object' &&
    r !== null &&
    Array.isArray(r.commands) &&
    Array.isArray(r.checkpoints) &&
    typeof r.ticks === 'number'
  );
};

export function loadAutosave(store: Store | null = defaultStore()): AutosavedMatch | null {
  if (!store) return null;
  try {
    const raw = store.getItem(AUTOSAVE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isAutosaved(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** False when it could not be stored (full quota, private window); the match carries on regardless. */
export function saveAutosave(entry: AutosavedMatch, store: Store | null = defaultStore()): boolean {
  if (!store) return false;
  try {
    store.setItem(AUTOSAVE_KEY, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export function clearAutosave(store: Store | null = defaultStore()): void {
  try {
    store?.removeItem(AUTOSAVE_KEY);
  } catch {
    // nothing to clear when storage is unavailable
  }
}

/**
 * Folds one autosave message into the log held so far: the new entries start at `fromCommand`
 * and `fromCheckpoint`, so repeated or overlapping messages never duplicate entries.
 */
export function mergeAutosave(
  log: Replay | null,
  m: {
    head: Pick<Replay, 'version' | 'map' | 'seed' | 'players' | 'mapX' | 'mapZ'>;
    fromCommand: number;
    commands: readonly Replay['commands'][number][];
    fromCheckpoint: number;
    checkpoints: readonly (readonly [number, number])[];
    ticks: number;
  },
): Replay {
  const base: Replay = log ?? { ...m.head, commands: [], checkpoints: [], ticks: 0 };
  // A gap (a lost message) leaves the log unusable beyond it: keep what is contiguous.
  const commands = base.commands.slice(0, m.fromCommand);
  const checkpoints = base.checkpoints.slice(0, m.fromCheckpoint);
  if (commands.length < m.fromCommand || checkpoints.length < m.fromCheckpoint) return base;
  return {
    ...base,
    commands: [...commands, ...m.commands],
    checkpoints: [...checkpoints, ...m.checkpoints.map((c): [number, number] => [c[0], c[1]])],
    ticks: m.ticks,
  };
}
