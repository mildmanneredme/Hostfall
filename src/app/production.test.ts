import { describe, expect, it } from 'vitest';
import type { ProductionCatalog, UiDelta } from '../sim/protocol';
import { SnapshotReader, SnapshotWriter, StructureFlag, snapshotByteLength } from '../sim/snapshot';
import { selectedStructure } from '../ui/hud/productionState';
import { buildStructureInfo, createProductionFeed, PICK_MARGIN_M } from './production';

const CATALOG: ProductionCatalog = {
  units: [
    { name: 'Wardens', cost: 100, cp: 20 },
    { name: 'Fusiliers', cost: 150, cp: 12 },
    { name: 'Sappers', cost: 60, cp: 8 },
  ],
  structures: [
    { name: 'Bastion', trains: [2] },
    { name: 'Muster', trains: [0, 1] },
  ],
};

const READY = StructureFlag.Complete | StructureFlag.Linked;

interface Rec {
  id: number;
  kind: number;
  owner: number;
  x: number;
  z: number;
  flags?: number;
  hp?: number;
  build?: number;
}

function snapshot(recs: Rec[]): SnapshotReader {
  const buffer = new ArrayBuffer(snapshotByteLength(0, 0, recs.length));
  const w = new SnapshotWriter(buffer, 0, recs.length);
  w.begin(1);
  for (const r of recs) {
    w.addStructure(r.id, r.kind, r.owner, r.x, r.z, r.flags ?? READY, r.hp ?? 100, r.build ?? 100);
  }
  w.finish();
  return new SnapshotReader(buffer);
}

const ui = (flux: number, queue: number[] = []): UiDelta =>
  ({ flux: [flux, flux], structureQueue: queue }) as unknown as UiDelta;

describe('buildStructureInfo', () => {
  it('lists what the structure trains and marks what the player can afford', () => {
    const info = buildStructureInfo(
      CATALOG,
      { id: 4, kind: 1, flags: READY, hp: 80, build: 100 },
      2,
      120,
    );
    expect(info).toMatchObject({
      id: 4,
      name: 'Muster',
      complete: true,
      linked: true,
      producing: false,
      queued: 2,
      hp: 80,
    });
    expect(info?.options.map((o) => [o.name, o.available])).toEqual([
      ['Wardens', true],
      ['Fusiliers', false],
    ]);
  });

  it('reports an unfinished or unlinked structure from its flags', () => {
    const building = buildStructureInfo(
      CATALOG,
      { id: 1, kind: 0, flags: 0, hp: 50, build: 40 },
      0,
      999,
    );
    expect(building).toMatchObject({ complete: false, linked: false, build: 40 });
    const busy = buildStructureInfo(
      CATALOG,
      { id: 1, kind: 0, flags: READY | StructureFlag.Producing, hp: 100, build: 100 },
      1,
      0,
    );
    expect(busy?.producing).toBe(true);
  });

  it('returns null for an unknown structure kind', () => {
    expect(
      buildStructureInfo(CATALOG, { id: 1, kind: 9, flags: READY, hp: 1, build: 1 }, 0, 0),
    ).toBe(null);
  });
});

describe('production feed', () => {
  const rig = () => {
    let me = 0;
    const feed = createProductionFeed({ localPlayer: () => me });
    feed.setCatalog(CATALOG, [5, 4]);
    return { feed, setMe: (p: number) => void (me = p) };
  };
  const recs: Rec[] = [
    { id: 3, kind: 0, owner: 0, x: 100, z: 100 },
    { id: 7, kind: 1, owner: 0, x: 130, z: 100 },
    { id: 9, kind: 0, owner: 1, x: 100, z: 200 },
  ];

  it('picks the local player’s structure within its footprint plus the margin, never an enemy’s', () => {
    const { feed } = rig();
    feed.onSnapshot(snapshot(recs), ui(0));
    expect(feed.pick(100, 100)).toBe(3);
    expect(feed.pick(100 + 5 + PICK_MARGIN_M - 0.1, 100)).toBe(3);
    expect(feed.pick(100 + 5 + PICK_MARGIN_M + 0.5, 100)).toBe(-1);
    expect(feed.pick(100, 200)).toBe(-1); // seat 1's structure
    expect(feed.pick(130, 101)).toBe(7);
  });

  it('picks by the seat being played', () => {
    const { feed, setMe } = rig();
    feed.onSnapshot(snapshot(recs), ui(0));
    setMe(1);
    expect(feed.pick(100, 200)).toBe(9);
    expect(feed.pick(100, 100)).toBe(-1);
  });

  it('publishes the selected structure with its queue and Flux, and clears it when it is destroyed', () => {
    const { feed } = rig();
    feed.onSnapshot(snapshot(recs), ui(500, [7, 3]));
    feed.select(7);
    feed.onSnapshot(snapshot(recs), ui(500, [7, 3]));
    expect(selectedStructure.value).toMatchObject({ id: 7, name: 'Muster', queued: 3 });
    expect(selectedStructure.value?.options.every((o) => o.available)).toBe(true);
    feed.onSnapshot(snapshot(recs), ui(100, [7, 3]));
    expect(selectedStructure.value?.options.map((o) => o.available)).toEqual([true, false]);
    feed.onSnapshot(snapshot([recs[0]!, recs[2]!]), ui(100));
    expect(selectedStructure.value).toBe(null);
    expect(feed.selected()).toBe(-1);
  });

  it('drops the selection when the structure changes hands', () => {
    const { feed } = rig();
    feed.select(3);
    feed.onSnapshot(snapshot([{ ...recs[0]!, owner: 1 }]), ui(0));
    expect(selectedStructure.value).toBe(null);
    expect(feed.selected()).toBe(-1);
  });

  it('clear() empties the panel at once', () => {
    const { feed } = rig();
    feed.select(3);
    feed.onSnapshot(snapshot(recs), ui(0));
    expect(selectedStructure.value).not.toBe(null);
    feed.clear();
    expect(selectedStructure.value).toBe(null);
  });
});
