/**
 * Render snapshot: the binary contract between the simulation worker and the
 * renderer (architecture doc 4.5). All multi-byte values are little-endian.
 *
 * Layout:
 *   header   24 bytes: six u32: tick, soldierCount, squadCount, structureCount,
 *            shellEvents, fxEvents
 *   soldiers 20 bytes each, written sorted by unit type (see {@link SnapshotWriter})
 *
 *   events   24 bytes each, after the soldiers: `fxEvents` records (see {@link FxKind}); of
 *            these `shellEvents` are shell launches and impacts. Presentation only.
 *   structures 16 bytes each, after the events: `structureCount` records (see
 *            {@link STRUCTURE_BYTES}), in ascending structure id.
 *
 * The squad count stays 0 until a later task defines that section. Positions are Float32 metres, converted from the
 * sim's fixed-point state at write time. `DataView.setFloat32` is used instead of a
 * Float32Array so this file does not store floats in sim state.
 *
 * Render, input and ui may import this file; it imports nothing.
 */

export const SNAPSHOT_HEADER_BYTES = 24;
export const SOLDIER_BYTES = 20;
export const FX_BYTES = 24;
/**
 * Structure record: x f32, z f32 (metres), kind u16 (index in the match's structure list), id u16
 * (stable while it stands), owner u8, flags u8 ({@link StructureFlag}), hp u8 and build u8 (percent,
 * 0 to 100; build is 100 once finished).
 */
export const STRUCTURE_BYTES = 16;
/** Most structures one snapshot carries. */
export const MAX_STRUCTURE_RECORDS = 512;
/** Bits of a structure record's flags. */
export const StructureFlag = { Complete: 1, Linked: 2, Producing: 4 } as const;
/** Most events one snapshot carries; extra events in a busy tick are dropped, never queued. */
export const MAX_FX = 512;

/**
 * Presentation events from the sim (art doc 1.8: effects launch to match damage already computed).
 * Record: kind u8, owner u8 (of the source), squad u16 (source), arg u16, pad u16, x f32, z f32,
 * x2 f32, z2 f32, positions in metres.
 *
 * - Shot: a ranged squad fired a volley from (x, z) at (x2, z2). `arg` is the damage dealt.
 * - Hit: a volley or melee blow landed on the target squad's soldiers at (x, z). `arg` is damage.
 * - Death: a soldier died at (x, z); `owner` is the victim's owner, `squad` the killer (NONE for shells).
 * - ShellLaunch: a gun fired from (x, z) at (x2, z2); `arg` is flight ticks.
 * - ShellImpact: a shell landed at (x, z); `arg` is the blast radius in decimetres.
 */
export const FxKind = { Shot: 1, Hit: 2, Death: 3, ShellLaunch: 4, ShellImpact: 5 } as const;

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

// Structure field offsets within a record.
const T_X = 0;
const T_Z = 4;
const T_KIND = 8;
const T_ID = 10;
const T_OWNER = 12;
const T_FLAGS = 13;
const T_HP = 14;
const T_BUILD = 15;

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

/** Bytes needed for a snapshot holding `soldierCount` soldiers and `fxCount` events. */
export function snapshotByteLength(soldierCount: number, fxCount = 0, structureCount = 0): number {
  return (
    SNAPSHOT_HEADER_BYTES +
    soldierCount * SOLDIER_BYTES +
    fxCount * FX_BYTES +
    structureCount * STRUCTURE_BYTES
  );
}

/** Allocates a buffer big enough for `maxSoldiers` and `maxFx`. Done once, then the buffer is pooled. */
export function createSnapshotBuffer(
  maxSoldiers: number = MAX_SOLDIERS,
  maxFx = 0,
  maxStructures = 0,
): ArrayBuffer {
  return new ArrayBuffer(snapshotByteLength(maxSoldiers, maxFx, maxStructures));
}

/**
 * Fills a pooled snapshot buffer. No allocation after construction: call `begin`, then
 * `addSoldier` for each visible soldier **in ascending unit type order**, then `finish`.
 */
export class SnapshotWriter {
  private readonly view: DataView;
  private readonly capacity: number;
  private readonly fxCapacity: number;
  private readonly structureCapacity: number;
  private count = 0;
  private fxCount = 0;
  private structureCount = 0;
  private shellFx = 0;
  private lastType = 0;

  /**
   * `fxCapacity` events and `structureCapacity` structure records are reserved at the end of the
   * buffer; soldiers get the rest.
   */
  constructor(buffer: ArrayBuffer, fxCapacity = 0, structureCapacity = 0) {
    this.view = new DataView(buffer);
    this.fxCapacity = fxCapacity;
    this.structureCapacity = structureCapacity;
    this.capacity = Math.min(
      MAX_SOLDIERS,
      Math.floor(
        (buffer.byteLength -
          SNAPSHOT_HEADER_BYTES -
          fxCapacity * FX_BYTES -
          structureCapacity * STRUCTURE_BYTES) /
          SOLDIER_BYTES,
      ),
    );
  }

  begin(tick: number): void {
    this.count = 0;
    this.fxCount = 0;
    this.structureCount = 0;
    this.shellFx = 0;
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

  /**
   * Appends one presentation event; call after every soldier is written. Positions are metres.
   * Returns false, writing nothing, when the event area is full.
   */
  addFx(
    kind: number,
    owner: number,
    squad: number,
    arg: number,
    x: number,
    z: number,
    x2: number,
    z2: number,
  ): boolean {
    if (this.fxCount >= this.fxCapacity) return false;
    const o = SNAPSHOT_HEADER_BYTES + this.count * SOLDIER_BYTES + this.fxCount * FX_BYTES;
    const v = this.view;
    v.setUint8(o, kind);
    v.setUint8(o + 1, owner);
    v.setUint16(o + 2, squad, LE);
    v.setUint16(o + 4, Math.min(65535, arg), LE);
    v.setUint16(o + 6, 0, LE);
    v.setFloat32(o + 8, x, LE);
    v.setFloat32(o + 12, z, LE);
    v.setFloat32(o + 16, x2, LE);
    v.setFloat32(o + 20, z2, LE);
    if (kind === FxKind.ShellLaunch || kind === FxKind.ShellImpact) this.shellFx++;
    this.fxCount++;
    return true;
  }

  /**
   * Appends one structure record; call after every soldier and event is written, in ascending id.
   * Positions are metres, `hp` and `build` percents. Returns false, writing nothing, when full.
   */
  addStructure(
    id: number,
    kind: number,
    owner: number,
    x: number,
    z: number,
    flags: number,
    hp: number,
    build: number,
  ): boolean {
    if (this.structureCount >= this.structureCapacity) return false;
    const o =
      SNAPSHOT_HEADER_BYTES +
      this.count * SOLDIER_BYTES +
      this.fxCount * FX_BYTES +
      this.structureCount * STRUCTURE_BYTES;
    const v = this.view;
    v.setFloat32(o + T_X, x, LE);
    v.setFloat32(o + T_Z, z, LE);
    v.setUint16(o + T_KIND, kind, LE);
    v.setUint16(o + T_ID, id, LE);
    v.setUint8(o + T_OWNER, owner);
    v.setUint8(o + T_FLAGS, flags);
    v.setUint8(o + T_HP, Math.max(0, Math.min(100, hp)));
    v.setUint8(o + T_BUILD, Math.max(0, Math.min(100, build)));
    this.structureCount++;
    return true;
  }

  /** Writes the counts and returns the number of valid bytes to transfer. */
  finish(): number {
    const v = this.view;
    v.setUint32(H_SOLDIERS, this.count, LE);
    v.setUint32(H_SQUADS, 0, LE);
    v.setUint32(H_STRUCTURES, this.structureCount, LE);
    v.setUint32(H_SHELLS, this.shellFx, LE);
    v.setUint32(H_FX, this.fxCount, LE);
    return snapshotByteLength(this.count, this.fxCount, this.structureCount);
  }
}

/** Reads a snapshot buffer without allocating per soldier. Construct once per pooled buffer. */
export class SnapshotReader {
  private readonly view: DataView;
  private soldiers = 0;
  private fxEvents = 0;
  private structures = 0;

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
    const fx = this.view.getUint32(H_FX, LE);
    const structures = this.view.getUint32(H_STRUCTURES, LE);
    if (snapshotByteLength(count, fx, structures) > this.view.byteLength) {
      throw new RangeError('Snapshot soldier count exceeds the buffer');
    }
    this.soldiers = count;
    this.fxEvents = fx;
    this.structures = structures;
  }

  /** Number of structure records (see {@link STRUCTURE_BYTES}). */
  get structureCount(): number {
    return this.structures;
  }
  private structAt(i: number): number {
    return (
      SNAPSHOT_HEADER_BYTES +
      this.soldiers * SOLDIER_BYTES +
      this.fxEvents * FX_BYTES +
      i * STRUCTURE_BYTES
    );
  }
  structX(i: number): number {
    return this.view.getFloat32(this.structAt(i) + T_X, LE);
  }
  structZ(i: number): number {
    return this.view.getFloat32(this.structAt(i) + T_Z, LE);
  }
  /** Index in the match's structure list (same order as the unit and structure tables). */
  structKind(i: number): number {
    return this.view.getUint16(this.structAt(i) + T_KIND, LE);
  }
  /** Stable structure id, the handle commands use. */
  structId(i: number): number {
    return this.view.getUint16(this.structAt(i) + T_ID, LE);
  }
  structOwner(i: number): number {
    return this.view.getUint8(this.structAt(i) + T_OWNER);
  }
  /** Bits of {@link StructureFlag}. */
  structFlags(i: number): number {
    return this.view.getUint8(this.structAt(i) + T_FLAGS);
  }
  /** Hit points, percent of the maximum. */
  structHp(i: number): number {
    return this.view.getUint8(this.structAt(i) + T_HP);
  }
  /** Construction progress, percent; 100 when finished. */
  structBuild(i: number): number {
    return this.view.getUint8(this.structAt(i) + T_BUILD);
  }

  get soldierCount(): number {
    return this.soldiers;
  }

  /** Number of presentation events (see {@link FxKind}). */
  get fxCount(): number {
    return this.fxEvents;
  }
  private fxAt(i: number): number {
    return SNAPSHOT_HEADER_BYTES + this.soldiers * SOLDIER_BYTES + i * FX_BYTES;
  }
  fxKind(i: number): number {
    return this.view.getUint8(this.fxAt(i));
  }
  fxOwner(i: number): number {
    return this.view.getUint8(this.fxAt(i) + 1);
  }
  fxSquad(i: number): number {
    return this.view.getUint16(this.fxAt(i) + 2, LE);
  }
  fxArg(i: number): number {
    return this.view.getUint16(this.fxAt(i) + 4, LE);
  }
  fxX(i: number): number {
    return this.view.getFloat32(this.fxAt(i) + 8, LE);
  }
  fxZ(i: number): number {
    return this.view.getFloat32(this.fxAt(i) + 12, LE);
  }
  fxX2(i: number): number {
    return this.view.getFloat32(this.fxAt(i) + 16, LE);
  }
  fxZ2(i: number): number {
    return this.view.getFloat32(this.fxAt(i) + 20, LE);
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

/** Bits of a `UiDelta.squadAbility` entry: what ability state a squad shows (Brace, Deploy, Volley). */
export const AbilityBit = { Braced: 1, Packed: 2, VolleyLoaded: 4, VolleyReady: 8 } as const;
