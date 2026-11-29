import { describe, expect, it } from 'vitest';
import { REPLAY_VERSION } from '../sim/core/replay';
import { MAX_REPLAYS, findReplay, loadReplays, saveReplay, type SavedReplay } from './replayStore';

function memory(): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

const entry = (id: string): SavedReplay => ({
  id,
  savedAt: 1,
  winner: 0,
  seat: 0,
  setup: { seed: 1, soldiers: 1000, mapId: 'open-field', difficulty: 'normal', aiSeat: 1 },
  replay: {
    version: REPLAY_VERSION,
    map: 'open-field',
    seed: 1,
    players: 2,
    mapX: 1,
    mapZ: 1,
    commands: [],
    checkpoints: [],
    ticks: 10,
  },
});

describe('saved replays', () => {
  it('keeps matches newest first and the last few only', () => {
    const store = memory();
    for (let i = 0; i < MAX_REPLAYS + 2; i++) expect(saveReplay(entry(`m${i}`), store)).toBe(true);
    const list = loadReplays(store);
    expect(list).toHaveLength(MAX_REPLAYS);
    expect(list[0]?.id).toBe(`m${MAX_REPLAYS + 1}`);
    expect(findReplay('m0', store)).toBeNull();
    expect(findReplay('m6', store)?.id).toBe('m6');
  });

  it('saving the same id again replaces it', () => {
    const store = memory();
    saveReplay(entry('a'), store);
    saveReplay(entry('a'), store);
    expect(loadReplays(store)).toHaveLength(1);
  });

  it('survives junk, a missing store and a store that refuses writes', () => {
    const store = memory();
    store.data.set('hostfall.replays', 'not json');
    expect(loadReplays(store)).toEqual([]);
    store.data.set('hostfall.replays', JSON.stringify([{ id: 5 }, entry('ok')]));
    expect(loadReplays(store).map((r) => r.id)).toEqual(['ok']);
    expect(loadReplays(null)).toEqual([]);
    expect(saveReplay(entry('x'), null)).toBe(false);
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(saveReplay(entry('x'), full)).toBe(false);
  });
});
