/**
 * Render snapshot: the binary contract between the simulation worker and the
 * renderer (architecture doc 4.5). All multi-byte values are little-endian.
 *
 * Layout:
 *   header   24 bytes: six u32: tick, soldierCount, squadCount, structureCount,
 *            shellEvents, fxEvents
 *   soldiers 20 bytes each, written sorted by unit type (see {@link SnapshotWriter})
 *
 * M1 writes the soldier section only; the squad, structure and event counts must be 0
 * until M2 defines those sections. Positions are Float32 metres, converted from the
 * sim's fixed-point state at write time. `DataView.setFloat32` is used instead of a
 * Float32Array so this file does not store floats in sim state.
 *
 * Render, input and ui may import this file; it imports nothing.
 */

export const SNAPSHOT_HEADER_BYTES = 24;
export const SOLDIER_BYTES = 20;

/** Largest soldier count a snapshot may hold (architecture doc 4.2 soldier capacity). */
export const MAX_SOLDIERS = 16384;

/** Bit 0 of a soldier's flags: set in the first snapshot after the soldier spawns (architecture doc 4.5). */
export const FLAG_FRESH = 1;

const LE = true;

// Header field offsets.
const H_TICK = 0;
const H_SOLDIERS = 4;
const H_SQUADS = 8;
const H_STRUCTURES = 12;
const H_SHELLS = 16;
const H_FX = 20;

// Soldier field offsets within a record.
const S_X = 0;
const S_Z = 4;
const S_HEADING = 8;
const S_TYPE = 10;
const S_SQUAD = 12;
const S_ANIM = 14;
const S_SEED = 15;
const S_OWNER = 16;
const S_FLAGS = 17;
const S_UID = 18;

export interface SnapshotHeader {
  tick: number;
  soldierCount: number;
  squadCount: number;
  structureCount: number;
  shellEvents: number;
  fxEvents: number;
}

export function createSnapshotHeader(): SnapshotHeader {
  return {
    tick: 0,
    soldierCount: 0,
    squadCount: 0,
    structureCount: 0,
    shellEvents: 0,
    fxEvents: 0,
  };
}

/** Bytes needed for a snapshot holding `soldierCount` soldiers and nothing else. */
export function snapshotByteLength(soldierCount: number): number {
  return SNAPSHOT_HEADER_BYTES + soldierCount * SOLDIER_BYTES;
}

/** Allocates a buffer big enough for `maxSoldiers`. Done once, then the buffer is pooled. */
export function createSnapshotBuffer(maxSoldiers: number = MAX_SOLDIERS): ArrayBuffer {
  return new ArrayBuffer(snapshotByteLength(maxSoldiers));
}

/**
 * Fills a pooled snapshot buffer. No allocation after construction: call `begin`, then
 * `addSoldier` for each visible soldier **in ascending unit type order**, then `finish`.
 */
export class SnapshotWriter {
  private readonly view: DataView;
  private readonly capacity: number;
  private count = 0;
  private lastType = 0;

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.capacity = Math.min(
      MAX_SOLDIERS,
      Math.floor((buffer.byteLength - SNAPSHOT_HEADER_BYTES) / SOLDIER_BYTES),
    );
  }

  begin(tick: number): void {
    this.count = 0;
    this.lastType = 0;
    this.view.setUint32(H_TICK, tick >>> 0, LE);
  }

  /**
   * Appends one soldier. `x` and `z` are metres; `heading` is brads (65,536 per turn).
   * `uid` is the soldier's stable id (below {@link MAX_SOLDIERS}); `flags` bit 0 is {@link FLAG_FRESH}.
   * Returns false, writing nothing, when the buffer is full.
   */
  addSoldier(
    x: number,
    z: number,
    heading: number,
    unitType: number,
    squadId: number,
    animState: number,
    animSeed: number,
    owner: number,
    flags: number,
    uid: number,
  ): boolean {
    if (this.count >= this.capacity) return false;
    if (uid >= MAX_SOLDIERS) throw new RangeError('Soldier uid out of range');
    if (unitType < this.lastType) {
      throw new RangeError('Soldiers must be written sorted by unit type');
    }
    this.lastType = unitType;
    const o = SNAPSHOT_HEADER_BYTES + this.count * SOLDIER_BYTES;
    const v = this.view;
    v.setFloat32(o + S_X, x, LE);
    v.setFloat32(o + S_Z, z, LE);
    v.setUint16(o + S_HEADING, heading, LE);
    v.setUint16(o + S_TYPE, unitType, LE);
    v.setUint16(o + S_SQUAD, squadId, LE);
    v.setUint8(o + S_ANIM, animState);
    v.setUint8(o + S_SEED, animSeed);
    v.setUint8(o + S_OWNER, owner);
    v.setUint8(o + S_FLAGS, flags);
    v.setUint16(o + S_UID, uid, LE);
    this.count++;
    return true;
  }

  /** Writes the counts and returns the number of valid bytes to transfer. */
  finish(): number {
    const v = this.view;
    v.setUint32(H_SOLDIERS, this.count, LE);
    v.setUint32(H_SQUADS, 0, LE);
    v.setUint32(H_STRUCTURES, 0, LE);
    v.setUint32(H_SHELLS, 0, LE);
    v.setUint32(H_FX, 0, LE);
    return snapshotByteLength(this.count);
  }
}

/** Reads a snapshot buffer without allocating per soldier. Construct once per pooled buffer. */
export class SnapshotReader {
  private readonly view: DataView;
  private soldiers = 0;

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.refresh();
  }

  /** Re-reads the soldier count after the buffer was refilled. Throws if it is inconsistent. */
  refresh(): void {
    if (this.view.byteLength < SNAPSHOT_HEADER_BYTES) {
      throw new RangeError('Snapshot shorter than its header');
    }
    const count = this.view.getUint32(H_SOLDIERS, LE);
    if (snapshotByteLength(count) > this.view.byteLength) {
      throw new RangeError('Snapshot soldier count exceeds the buffer');
    }
    this.soldiers = count;
  }

  get soldierCount(): number {
    return this.soldiers;
  }

  /** Tick number from the header. */
  get tick(): number {
    return this.view.getUint32(H_TICK, LE);
  }

  readHeader(out: SnapshotHeader): void {
    const v = this.view;
    out.tick = v.getUint32(H_TICK, LE);
    out.soldierCount = v.getUint32(H_SOLDIERS, LE);
    out.squadCount = v.getUint32(H_SQUADS, LE);
    out.structureCount = v.getUint32(H_STRUCTURES, LE);
    out.shellEvents = v.getUint32(H_SHELLS, LE);
    out.fxEvents = v.getUint32(H_FX, LE);
  }

  x(i: number): number {
    return this.view.getFloat32(this.at(i) + S_X, LE);
  }
  z(i: number): number {
    return this.view.getFloat32(this.at(i) + S_Z, LE);
  }
  /** Heading in brads, 0 to 65,535. */
  heading(i: number): number {
    return this.view.getUint16(this.at(i) + S_HEADING, LE);
  }
  unitType(i: number): number {
    return this.view.getUint16(this.at(i) + S_TYPE, LE);
  }
  squadId(i: number): number {
    return this.view.getUint16(this.at(i) + S_SQUAD, LE);
  }
  animState(i: number): number {
    return this.view.getUint8(this.at(i) + S_ANIM);
  }
  animSeed(i: number): number {
    return this.view.getUint8(this.at(i) + S_SEED);
  }
  owner(i: number): number {
    return this.view.getUint8(this.at(i) + S_OWNER);
  }
  flags(i: number): number {
    return this.view.getUint8(this.at(i) + S_FLAGS);
  }
  /** Stable soldier id, unchanged while the soldier lives. */
  uid(i: number): number {
    return this.view.getUint16(this.at(i) + S_UID, LE);
  }

  /**
   * Fills `starts` with the first soldier index of each unit type and `counts` with how
   * many there are (both length `types`), relying on the sorted-by-type guarantee, so a
   * renderer can upload each type's contiguous range. Unit types at or above `types`
   * are ignored. One pass, no allocation.
   */
  typeRanges(starts: Int32Array, counts: Int32Array, types: number): void {
    for (let t = 0; t < types; t++) {
      starts[t] = 0;
      counts[t] = 0;
    }
    for (let i = 0; i < this.soldiers; i++) {
      const t = this.unitType(i);
      if (t >= types) continue;
      if ((counts[t] ?? 0) === 0) starts[t] = i;
      counts[t] = (counts[t] ?? 0) + 1;
    }
  }

  private at(i: number): number {
    return SNAPSHOT_HEADER_BYTES + i * SOLDIER_BYTES;
  }
}
