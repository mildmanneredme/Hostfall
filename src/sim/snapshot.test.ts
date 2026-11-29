import { describe, expect, it } from 'vitest';
import {
  createSnapshotBuffer,
  createSnapshotHeader,
  MAX_SOLDIERS,
  SNAPSHOT_HEADER_BYTES,
  SnapshotReader,
  SnapshotWriter,
  SOLDIER_BYTES,
  snapshotByteLength,
  STRUCTURE_BYTES,
  StructureFlag,
  FxKind,
} from './snapshot';

/** Small deterministic generator so the test needs no Math.random. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('snapshot layout', () => {
  it('is 24 header bytes plus 20 bytes per soldier', () => {
    expect(SNAPSHOT_HEADER_BYTES).toBe(24);
    expect(SOLDIER_BYTES).toBe(20);
    expect(snapshotByteLength(0)).toBe(24);
    expect(snapshotByteLength(10_000)).toBe(24 + 200_000);
    expect(createSnapshotBuffer(100).byteLength).toBe(2024);
    expect(createSnapshotBuffer().byteLength).toBe(snapshotByteLength(MAX_SOLDIERS));
  });

  it('writes the documented little-endian byte layout', () => {
    const buffer = createSnapshotBuffer(2);
    const w = new SnapshotWriter(buffer);
    w.begin(0x01020304);
    w.addSoldier(1.5, -2.25, 0x1234, 3, 0x0506, 7, 8, 9, 10, 0x0b0c);
    expect(w.finish()).toBe(snapshotByteLength(1));
    const bytes = new Uint8Array(buffer);
    expect(Array.from(bytes.subarray(0, 8))).toEqual([4, 3, 2, 1, 1, 0, 0, 0]);
    const s = Array.from(bytes.subarray(24, 44));
    // x = 1.5 (0x3FC00000), z = -2.25 (0xC0100000), heading, type, squad, anim, seed, owner, flags, uid
    expect(s).toEqual([
      0x00, 0x00, 0xc0, 0x3f, 0x00, 0x00, 0x10, 0xc0, 0x34, 0x12, 0x03, 0x00, 0x06, 0x05, 7, 8, 9,
      10, 0x0c, 0x0b,
    ]);
  });
});

describe('uid range', () => {
  it('rejects a uid at or above MAX_SOLDIERS so sim bugs fail loudly', () => {
    const w = new SnapshotWriter(createSnapshotBuffer(2));
    w.begin(0);
    expect(() => w.addSoldier(0, 0, 0, 0, 0, 0, 0, 0, 0, MAX_SOLDIERS)).toThrow(RangeError);
    expect(w.addSoldier(0, 0, 0, 0, 0, 0, 0, 0, 0, MAX_SOLDIERS - 1)).toBe(true);
  });
});

describe('snapshot round trip', () => {
  it('decodes every field exactly for thousands of soldiers', () => {
    const rand = lcg(42);
    const n = 5000;
    const expected: number[][] = [];
    for (let i = 0; i < n; i++) {
      expected.push([
        Math.fround(rand() * 384),
        Math.fround(rand() * 384),
        Math.floor(rand() * 65536),
        Math.floor((i * 4) / n), // sorted by unit type
        Math.floor(rand() * 1024),
        Math.floor(rand() * 256),
        Math.floor(rand() * 256),
        Math.floor(rand() * 8),
        Math.floor(rand() * 256),
        Math.floor(rand() * 16384),
      ]);
    }
    const buffer = createSnapshotBuffer(n);
    const w = new SnapshotWriter(buffer);
    w.begin(777);
    for (const e of expected) {
      expect(
        w.addSoldier(e[0]!, e[1]!, e[2]!, e[3]!, e[4]!, e[5]!, e[6]!, e[7]!, e[8]!, e[9]!),
      ).toBe(true);
    }
    w.finish();

    const r = new SnapshotReader(buffer);
    const header = createSnapshotHeader();
    r.readHeader(header);
    expect(header).toEqual({
      tick: 777,
      soldierCount: n,
      squadCount: 0,
      structureCount: 0,
      shellEvents: 0,
      fxEvents: 0,
    });
    expect(r.soldierCount).toBe(n);
    for (let i = 0; i < n; i++) {
      const e = expected[i]!;
      expect([
        r.x(i),
        r.z(i),
        r.heading(i),
        r.unitType(i),
        r.squadId(i),
        r.animState(i),
        r.animSeed(i),
        r.owner(i),
        r.flags(i),
        r.uid(i),
      ]).toEqual(e);
    }
  });

  it('converts positions to Float32 (about 2 cm resolution at 384 m)', () => {
    const buffer = createSnapshotBuffer(1);
    const w = new SnapshotWriter(buffer);
    w.begin(0);
    w.addSoldier(383.999, 0.001, 0, 0, 0, 0, 0, 0, 0, 0);
    w.finish();
    const r = new SnapshotReader(buffer);
    expect(Math.abs(r.x(0) - 383.999)).toBeLessThan(0.00002);
    expect(r.z(0)).toBeCloseTo(0.001, 7);
  });

  it('reuses a pooled buffer: a refill with fewer soldiers reports the new count', () => {
    const buffer = createSnapshotBuffer(10);
    const w = new SnapshotWriter(buffer);
    const r = new SnapshotReader(buffer);
    w.begin(1);
    for (let i = 0; i < 10; i++) w.addSoldier(i, i, 0, 0, 0, 0, 0, 0, 0, 0);
    w.finish();
    r.refresh();
    expect(r.soldierCount).toBe(10);
    w.begin(2);
    for (let i = 0; i < 3; i++) w.addSoldier(100 + i, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    expect(w.finish()).toBe(snapshotByteLength(3));
    r.refresh();
    expect(r.soldierCount).toBe(3);
    expect(r.x(2)).toBe(102);
  });
});

describe('snapshot guards', () => {
  it('refuses soldiers past capacity and out-of-order unit types', () => {
    const w = new SnapshotWriter(createSnapshotBuffer(2));
    w.begin(0);
    expect(w.addSoldier(0, 0, 0, 1, 0, 0, 0, 0, 0, 0)).toBe(true);
    expect(() => w.addSoldier(0, 0, 0, 0, 0, 0, 0, 0, 0, 0)).toThrow(RangeError);
    expect(w.addSoldier(0, 0, 0, 1, 0, 0, 0, 0, 0, 0)).toBe(true);
    expect(w.addSoldier(0, 0, 0, 2, 0, 0, 0, 0, 0, 0)).toBe(false);
    expect(w.finish()).toBe(snapshotByteLength(2));
  });

  it('rejects a buffer whose count does not fit', () => {
    const buffer = createSnapshotBuffer(2);
    new DataView(buffer).setUint32(4, 3, true);
    expect(() => new SnapshotReader(buffer)).toThrow(RangeError);
    expect(() => new SnapshotReader(new ArrayBuffer(10))).toThrow(RangeError);
  });
});

describe('typeRanges', () => {
  it('finds each unit type as one contiguous range', () => {
    const counts = [3, 0, 5, 2];
    const buffer = createSnapshotBuffer(20);
    const w = new SnapshotWriter(buffer);
    w.begin(0);
    counts.forEach((c, type) => {
      for (let i = 0; i < c; i++) w.addSoldier(0, 0, 0, type, 0, 0, 0, 0, 0, 0);
    });
    w.finish();
    const r = new SnapshotReader(buffer);
    const starts = new Int32Array(4);
    const got = new Int32Array(4);
    r.typeRanges(starts, got, 4);
    expect(Array.from(got)).toEqual(counts);
    expect(starts[0]).toBe(0);
    expect(starts[2]).toBe(3);
    expect(starts[3]).toBe(8);
  });
});

describe('structure section', () => {
  it('sits after the soldiers and events and round-trips every field', () => {
    expect(STRUCTURE_BYTES).toBe(16);
    const buffer = createSnapshotBuffer(8, 4, 4);
    const w = new SnapshotWriter(buffer, 4, 4);
    w.begin(77);
    w.addSoldier(1, 2, 3, 0, 5, 0, 0, 1, 0, 6);
    w.addFx(FxKind.Hit, 1, 5, 9, 10, 11, 12, 13);
    w.addStructure(7, 3, 1, 100.5, -20.25, StructureFlag.Complete | StructureFlag.Linked, 80, 100);
    w.addStructure(9, 4, 0, 30, 40, StructureFlag.Producing, 250, 33);
    expect(w.finish()).toBe(snapshotByteLength(1, 1, 2));
    const r = new SnapshotReader(buffer);
    expect(r.structureCount).toBe(2);
    expect(r.soldierCount).toBe(1);
    expect(r.fxCount).toBe(1);
    expect(r.fxX(0)).toBe(10);
    expect(r.structId(0)).toBe(7);
    expect(r.structKind(0)).toBe(3);
    expect(r.structOwner(0)).toBe(1);
    expect(r.structX(0)).toBe(100.5);
    expect(r.structZ(0)).toBe(-20.25);
    expect(r.structFlags(0)).toBe(StructureFlag.Complete | StructureFlag.Linked);
    expect(r.structHp(0)).toBe(80);
    expect(r.structBuild(0)).toBe(100);
    expect(r.structHp(1)).toBe(100); // clamped
    expect(r.structBuild(1)).toBe(33);
    const h = createSnapshotHeader();
    r.readHeader(h);
    expect(h.structureCount).toBe(2);
  });

  it('refuses records past capacity and is empty after begin', () => {
    const buffer = createSnapshotBuffer(2, 0, 1);
    const w = new SnapshotWriter(buffer, 0, 1);
    w.begin(1);
    expect(w.addStructure(1, 0, 0, 0, 0, 0, 100, 100)).toBe(true);
    expect(w.addStructure(2, 0, 0, 0, 0, 0, 100, 100)).toBe(false);
    w.finish();
    w.begin(2);
    w.finish();
    expect(new SnapshotReader(buffer).structureCount).toBe(0);
  });
});
