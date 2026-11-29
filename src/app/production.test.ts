import { describe, expect, it } from 'vitest';
import type { ProductionCatalog, UiDelta } from '../sim/protocol';
import { SnapshotReader, SnapshotWriter, StructureFlag, snapshotByteLength } from '../sim/snapshot';
import { selectedStructure } from '../ui/hud/productionState';
import {
  buildStructureInfo,
  createProductionFeed,
  PICK_MARGIN_PX,
  type Project,
} from './production';

const CATALOG: ProductionCatalog = {
  units: [
    { name: 'Wardens', cost: 100, cp: 20, abilities: [1, 0] },
    { name: 'Fusiliers', cost: 150, cp: 12, abilities: [2, 0] },
    { name: 'Sappers', cost: 60, cp: 8, abilities: [3, 0] },
  ],
  structures: [
    { name: 'Bastion', trains: [2] },
    { name: 'Muster', trains: [0, 1] },
  ],
};

// 10 px per metre; terrain rises with x, so a structure is drawn higher on screen than its flat
// ground point (the case a flat-plane pick misses).
const rise = (x: number): number => x * 0.5;
const project: Project = (x, z, out) => {
  out.x = x * 10;
  out.y = 2000 - z * 10 - rise(x) * 10;
};
const screenOf = (x: number, z: number) => ({ x: x * 10, y: 2000 - z * 10 - rise(x) * 10 });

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
  ({
    flux: [flux, flux],
    structureQueue: queue,
    cpUsed: [0, 0],
    cpCap: [1000, 1000],
  }) as unknown as UiDelta;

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

  it('marks an option unavailable when it would pass the command-point cap', () => {
    const info = buildStructureInfo(
      CATALOG,
      { id: 4, kind: 1, flags: READY, hp: 80, build: 100 },
      0,
      999,
      15,
    );
    expect(info?.options.map((o) => [o.name, o.available])).toEqual([
      ['Wardens', false], // 20 CP > 15 free
      ['Fusiliers', true], // 12 CP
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

  it('picks the local player’s structure where it is drawn, never an enemy’s', () => {
    const { feed } = rig();
    feed.onSnapshot(snapshot(recs), ui(0));
    const foot = screenOf(100, 100);
    expect(feed.pick(foot.x, foot.y, project)).toBe(3);
    // The body and roof, well above the foot on screen, still hit.
    expect(feed.pick(foot.x, foot.y - 40, project)).toBe(3);
    // Just inside the footprint plus the margin (5 m is 50 px across and 25 px up the slope).
    const reach = Math.hypot(50, 25) + PICK_MARGIN_PX;
    expect(feed.pick(foot.x + reach - 1, foot.y, project)).toBe(3);
    expect(feed.pick(foot.x + reach + 2, foot.y, project)).toBe(-1);
    // The flat ground point (no terrain rise) is nowhere near the drawn structure.
    expect(feed.pick(100 * 10, 2000 - 100 * 10, project)).toBe(-1);
    const enemy = screenOf(100, 200);
    expect(feed.pick(enemy.x, enemy.y, project)).toBe(-1); // seat 1's structure
    const muster = screenOf(130, 100);
    expect(feed.pick(muster.x, muster.y - 5, project)).toBe(7);
  });

  it('gives a small structure a touch target of at least 44 px', () => {
    const { feed } = rig();
    feed.onSnapshot(snapshot([{ id: 1, kind: 1, owner: 0, x: 50, z: 50 }]), ui(0));
    feed.setCatalog(CATALOG, [5, 0]); // zero-footprint kind
    const p = screenOf(50, 50);
    expect(feed.pick(p.x + 21, p.y, project)).toBe(1);
    expect(feed.pick(p.x, p.y + 21, project)).toBe(1);
  });

  it('picks by the seat being played', () => {
    const { feed, setMe } = rig();
    feed.onSnapshot(snapshot(recs), ui(0));
    setMe(1);
    const enemy = screenOf(100, 200);
    expect(feed.pick(enemy.x, enemy.y, project)).toBe(9);
    const mine = screenOf(100, 100);
    expect(feed.pick(mine.x, mine.y, project)).toBe(-1);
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
