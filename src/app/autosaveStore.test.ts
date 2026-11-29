import { describe, expect, it } from 'vitest';
import {
  AUTOSAVE_KEY,
  clearAutosave,
  loadAutosave,
  mergeAutosave,
  saveAutosave,
  type AutosavedMatch,
} from './autosaveStore';
import type { Replay } from '../sim/core/replay';

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const replay: Replay = {
  version: 2,
  map: 'open-field',
  seed: 1,
  players: 2,
  mapX: 1,
  mapZ: 1,
  commands: [],
  checkpoints: [[50, 7]],
  ticks: 60,
};
const match: AutosavedMatch = {
  savedAt: 1,
  seat: 0,
  setup: { seed: 1, soldiers: 1000, mapId: 'open-field', difficulty: 'normal', aiSeat: 1 },
  replay,
};

describe('autosave store', () => {
  it('round-trips, clears, and survives junk and missing storage', () => {
    const s = memory();
    expect(loadAutosave(s)).toBeNull();
    expect(saveAutosave(match, s)).toBe(true);
    expect(loadAutosave(s)).toEqual(match);
    clearAutosave(s);
    expect(loadAutosave(s)).toBeNull();
    s.data.set(AUTOSAVE_KEY, '{"nope":1}');
    expect(loadAutosave(s)).toBeNull();
    s.data.set(AUTOSAVE_KEY, 'not json');
    expect(loadAutosave(s)).toBeNull();
    expect(saveAutosave(match, null)).toBe(false);
    expect(loadAutosave(null)).toBeNull();
    const full = {
      ...memory(),
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(saveAutosave(match, full)).toBe(false);
  });

  it('merges pieces by position and ignores a gap', () => {
    const head = { version: 2, map: 'm', seed: 1, players: 2, mapX: 1, mapZ: 1 };
    const cmd = (at: number) => ({
      at,
      tick: at + 2,
      playerId: 0,
      type: 1,
      squadIds: [1],
      x: 0,
      z: 0,
      arg: 0,
      flags: 0,
    });
    const one = mergeAutosave(null, {
      head,
      fromCommand: 0,
      commands: [cmd(1), cmd(2)],
      fromCheckpoint: 0,
      checkpoints: [[50, 1]],
      ticks: 100,
    });
    const two = mergeAutosave(one, {
      head,
      fromCommand: 2,
      commands: [cmd(3)],
      fromCheckpoint: 1,
      checkpoints: [[100, 2]],
      ticks: 150,
    });
    expect(two.commands.map((c) => c.at)).toEqual([1, 2, 3]);
    expect(two.ticks).toBe(150);
    // A message that starts beyond what is held (one was lost) is dropped, not misplaced.
    const gap = mergeAutosave(two, {
      head,
      fromCommand: 9,
      commands: [cmd(9)],
      fromCheckpoint: 5,
      checkpoints: [],
      ticks: 900,
    });
    expect(gap).toBe(two);
  });
});
