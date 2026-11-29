import { FLAG_FRESH, MAX_SOLDIERS } from '../snapshot';
import { createRng, rngNext, type RngState } from './rng';

/**
 * Simulation world: structure-of-arrays stores sized once at match start (docs/03 section
 * 4.2). Nothing here allocates after {@link createWorld}.
 *
 * Soldiers live in one dense array `[0, soldierCount)`. Each squad owns a contiguous range
 * of it, and the ranges tile the array in `squadOrder` order. A soldier's index changes
 * when it is swap-removed or the array is compacted, so every soldier carries a `uid` that
 * stays fixed for its life. Uids come from a FIFO ring, so a freed uid is reused as late as
 * possible.
 *
 * Deaths are two steps. {@link killSoldier} swaps the dead soldier to the end of its squad's
 * range and shrinks the squad's live `count` (the dead sit in a tail of `dead` entries).
 * {@link compactSoldiers} then closes the gaps in one linear pass; the damage system calls
 * it once per tick, after all deaths of that tick.
 */

export const MAX_SQUADS = 1024;
export const MAX_STRUCTURES = 512;
export const MAX_SHELLS = 256;
/** Presentation events kept between snapshots (matches the snapshot's MAX_FX). */
export const MAX_FX_EVENTS = 512;
export const MAX_WELLSPRINGS = 32;
/** Soldiers per squad: `slot` is a Uint8. */
export const MAX_SQUAD_SOLDIERS = 255;
/** Orders held per squad (a fixed ring). */
export const ORDER_RING = 8;
/** "No squad", "no target", "no path" in Uint16 fields. */
export const NONE = 0xffff;

/** Fixed-capacity FIFO of ids held in a typed array. `size` of `ids.length` means full. */
export interface IdRing {
  readonly ids: Uint16Array;
  head: number;
  tail: number;
  size: number;
}

function createIdRing(capacity: number): IdRing {
  const ids = new Uint16Array(capacity);
  for (let i = 0; i < capacity; i++) ids[i] = i;
  return { ids, head: 0, tail: 0, size: capacity };
}

function ringTake(ring: IdRing): number {
  const id = ring.ids[ring.head] as number;
  ring.head = ring.head + 1 === ring.ids.length ? 0 : ring.head + 1;
  ring.size--;
  return id;
}

function ringGive(ring: IdRing, id: number): void {
  ring.ids[ring.tail] = id;
  ring.tail = ring.tail + 1 === ring.ids.length ? 0 : ring.tail + 1;
  ring.size++;
}

type SoldierArray = Int32Array | Int16Array | Uint16Array | Uint8Array;

export interface Soldiers {
  uid: Uint16Array;
  posX: Int32Array;
  posZ: Int32Array;
  velX: Int16Array;
  velZ: Int16Array;
  heading: Uint16Array;
  hp: Int16Array;
  squad: Uint16Array;
  slot: Uint8Array;
  animState: Uint8Array;
  animSeed: Uint8Array;
  flags: Uint8Array;
}

export interface Squads {
  alive: Uint8Array;
  centreX: Int32Array;
  centreZ: Int32Array;
  facing: Uint16Array;
  unitType: Uint16Array;
  owner: Uint8Array;
  formation: Uint8Array;
  stance: Uint8Array;
  /** Frontage cap in steps of FRONTAGE_UNIT_Q8; 0 is the formation's natural width. */
  frontage: Uint8Array;
  /** Veterancy rank 0 to 3, earned by damage dealt. */
  vet: Uint8Array;
  /** First soldier index of the squad's range. */
  first: Uint16Array;
  /** Live soldiers: `[first, first + count)`. */
  count: Uint16Array;
  /** Killed soldiers still sitting at the end of the range until the next compaction. */
  dead: Uint16Array;
  target: Uint16Array;
  stateMeter: Int16Array;
  pathHandle: Uint16Array;
  /** Order ring: `orderHead` is the front, `orderLen` the number queued. */
  orderHead: Uint8Array;
  orderLen: Uint8Array;
  orderKind: Uint8Array;
  orderX: Int32Array;
  orderZ: Int32Array;
  orderArg: Uint16Array;
}

export interface Structures {
  alive: Uint8Array;
  posX: Int32Array;
  posZ: Int32Array;
  kind: Uint16Array;
  owner: Uint8Array;
  hp: Int16Array;
  progress: Int16Array;
}

export interface Shells {
  alive: Uint8Array;
  posX: Int32Array;
  posZ: Int32Array;
  targetX: Int32Array;
  targetZ: Int32Array;
  kind: Uint8Array;
  owner: Uint8Array;
  ticksLeft: Uint8Array;
}

/**
 * Presentation events (shots, hits, deaths, shell launches and impacts) queued by the combat
 * systems and drained into each snapshot. Not simulation state: nothing reads them back and they
 * are not hashed. Positions are Q8; a full queue drops new events.
 */
export interface FxQueue {
  count: number;
  kind: Uint8Array;
  owner: Uint8Array;
  squad: Uint16Array;
  arg: Uint16Array;
  x: Int32Array;
  z: Int32Array;
  x2: Int32Array;
  z2: Int32Array;
}

export interface Wellsprings {
  count: number;
  posX: Int32Array;
  posZ: Int32Array;
  owner: Uint8Array;
  remaining: Int32Array;
}

export interface World {
  tick: number;
  rng: RngState;
  soldierCount: number;
  /** Killed soldiers not yet compacted away. */
  pendingDead: number;
  soldiers: Soldiers;
  /** The soldier arrays as a list, for moves and swaps that touch every field. */
  soldierFields: readonly SoldierArray[];
  squads: Squads;
  /** Live squad ids in the order their ranges appear in the soldier array. */
  squadOrder: Uint16Array;
  squadOrderLen: number;
  freeUids: IdRing;
  freeSquads: IdRing;
  structures: Structures;
  shells: Shells;
  fx: FxQueue;
  wellsprings: Wellsprings;
}

export function createWorld(seed: number): World {
  const soldiers: Soldiers = {
    uid: new Uint16Array(MAX_SOLDIERS),
    posX: new Int32Array(MAX_SOLDIERS),
    posZ: new Int32Array(MAX_SOLDIERS),
    velX: new Int16Array(MAX_SOLDIERS),
    velZ: new Int16Array(MAX_SOLDIERS),
    heading: new Uint16Array(MAX_SOLDIERS),
    hp: new Int16Array(MAX_SOLDIERS),
    squad: new Uint16Array(MAX_SOLDIERS),
    slot: new Uint8Array(MAX_SOLDIERS),
    animState: new Uint8Array(MAX_SOLDIERS),
    animSeed: new Uint8Array(MAX_SOLDIERS),
    flags: new Uint8Array(MAX_SOLDIERS),
  };
  const n = MAX_SQUADS;
  const o = MAX_SQUADS * ORDER_RING;
  return {
    tick: 0,
    rng: createRng(seed),
    soldierCount: 0,
    pendingDead: 0,
    soldiers,
    soldierFields: [
      soldiers.uid,
      soldiers.posX,
      soldiers.posZ,
      soldiers.velX,
      soldiers.velZ,
      soldiers.heading,
      soldiers.hp,
      soldiers.squad,
      soldiers.slot,
      soldiers.animState,
      soldiers.animSeed,
      soldiers.flags,
    ],
    squads: {
      alive: new Uint8Array(n),
      centreX: new Int32Array(n),
      centreZ: new Int32Array(n),
      facing: new Uint16Array(n),
      unitType: new Uint16Array(n),
      owner: new Uint8Array(n),
      formation: new Uint8Array(n),
      stance: new Uint8Array(n),
      frontage: new Uint8Array(n),
      vet: new Uint8Array(n),
      first: new Uint16Array(n),
      count: new Uint16Array(n),
      dead: new Uint16Array(n),
      target: new Uint16Array(n).fill(NONE),
      stateMeter: new Int16Array(n),
      pathHandle: new Uint16Array(n).fill(NONE),
      orderHead: new Uint8Array(n),
      orderLen: new Uint8Array(n),
      orderKind: new Uint8Array(o),
      orderX: new Int32Array(o),
      orderZ: new Int32Array(o),
      orderArg: new Uint16Array(o),
    },
    squadOrder: new Uint16Array(n),
    squadOrderLen: 0,
    freeUids: createIdRing(MAX_SOLDIERS),
    freeSquads: createIdRing(MAX_SQUADS),
    structures: {
      alive: new Uint8Array(MAX_STRUCTURES),
      posX: new Int32Array(MAX_STRUCTURES),
      posZ: new Int32Array(MAX_STRUCTURES),
      kind: new Uint16Array(MAX_STRUCTURES),
      owner: new Uint8Array(MAX_STRUCTURES),
      hp: new Int16Array(MAX_STRUCTURES),
      progress: new Int16Array(MAX_STRUCTURES),
    },
    shells: {
      alive: new Uint8Array(MAX_SHELLS),
      posX: new Int32Array(MAX_SHELLS),
      posZ: new Int32Array(MAX_SHELLS),
      targetX: new Int32Array(MAX_SHELLS),
      targetZ: new Int32Array(MAX_SHELLS),
      kind: new Uint8Array(MAX_SHELLS),
      owner: new Uint8Array(MAX_SHELLS),
      ticksLeft: new Uint8Array(MAX_SHELLS),
    },
    fx: {
      count: 0,
      kind: new Uint8Array(MAX_FX_EVENTS),
      owner: new Uint8Array(MAX_FX_EVENTS),
      squad: new Uint16Array(MAX_FX_EVENTS),
      arg: new Uint16Array(MAX_FX_EVENTS),
      x: new Int32Array(MAX_FX_EVENTS),
      z: new Int32Array(MAX_FX_EVENTS),
      x2: new Int32Array(MAX_FX_EVENTS),
      z2: new Int32Array(MAX_FX_EVENTS),
    },
    wellsprings: {
      count: 0,
      posX: new Int32Array(MAX_WELLSPRINGS),
      posZ: new Int32Array(MAX_WELLSPRINGS),
      owner: new Uint8Array(MAX_WELLSPRINGS),
      remaining: new Int32Array(MAX_WELLSPRINGS),
    },
  };
}

export interface SquadSpec {
  readonly owner: number;
  readonly unitType: number;
  /** Soldiers to spawn, 1 to {@link MAX_SQUAD_SOLDIERS}. */
  readonly count: number;
  readonly hp: number;
  /** Spawn position in 1/256 m; formation placement moves them later. */
  readonly x: number;
  readonly z: number;
  /** Heading in brads. */
  readonly facing: number;
  readonly formation: number;
  readonly stance: number;
}

/** Fills `count` new soldiers starting at `at` for squad `id`. Uids come from the FIFO ring. */
function initSoldiers(
  w: World,
  id: number,
  at: number,
  count: number,
  slotBase: number,
  hp: number,
  x: number,
  z: number,
  facing: number,
): void {
  const s = w.soldiers;
  for (let k = 0; k < count; k++) {
    const i = at + k;
    s.uid[i] = ringTake(w.freeUids);
    s.posX[i] = x;
    s.posZ[i] = z;
    s.velX[i] = 0;
    s.velZ[i] = 0;
    s.heading[i] = facing;
    s.hp[i] = hp;
    s.squad[i] = id;
    s.slot[i] = slotBase + k;
    s.animState[i] = 0;
    s.animSeed[i] = rngNext(w.rng) & 0xff;
    s.flags[i] = FLAG_FRESH;
  }
}

/** Moves `n` soldiers from `from` to `to` (ranges may overlap), every field. */
function moveSoldiers(w: World, from: number, to: number, n: number): void {
  if (n <= 0 || from === to) return;
  const fields = w.soldierFields;
  for (let f = 0; f < fields.length; f++)
    (fields[f] as SoldierArray).copyWithin(to, from, from + n);
}

/** Position of squad `id` within `squadOrder`, or -1. */
function orderIndex(w: World, id: number): number {
  for (let k = 0; k < w.squadOrderLen; k++) if (w.squadOrder[k] === id) return k;
  return -1;
}

/**
 * Creates a squad with `spec.count` soldiers appended at the end of the soldier array.
 * Returns the squad id, or -1 when there is no room (squad ids, soldier capacity or uids).
 */
export function createSquad(w: World, spec: SquadSpec): number {
  const n = spec.count;
  if (n < 1 || n > MAX_SQUAD_SOLDIERS) return -1;
  compactSoldiers(w);
  if (w.freeSquads.size === 0 || w.soldierCount + n > MAX_SOLDIERS || w.freeUids.size < n) {
    return -1;
  }
  const id = ringTake(w.freeSquads);
  const q = w.squads;
  q.alive[id] = 1;
  q.centreX[id] = spec.x;
  q.centreZ[id] = spec.z;
  q.facing[id] = spec.facing;
  q.unitType[id] = spec.unitType;
  q.owner[id] = spec.owner;
  q.formation[id] = spec.formation;
  q.stance[id] = spec.stance;
  q.frontage[id] = 0;
  q.vet[id] = 0;
  q.first[id] = w.soldierCount;
  q.count[id] = n;
  q.dead[id] = 0;
  q.target[id] = NONE;
  q.stateMeter[id] = 0;
  q.pathHandle[id] = NONE;
  q.orderHead[id] = 0;
  q.orderLen[id] = 0;
  initSoldiers(w, id, w.soldierCount, n, 0, spec.hp, spec.x, spec.z, spec.facing);
  w.soldierCount += n;
  w.squadOrder[w.squadOrderLen++] = id;
  return id;
}

/**
 * Adds up to `n` soldiers to the end of squad `id`'s range, shifting later squads up.
 * Returns how many were added (fewer than `n` when a limit is hit, 0 for a dead squad).
 */
export function addSoldiers(
  w: World,
  id: number,
  n: number,
  hp: number,
  x: number,
  z: number,
): number {
  const q = w.squads;
  if (id < 0 || id >= MAX_SQUADS || q.alive[id] === 0 || n <= 0) return 0;
  compactSoldiers(w);
  const room = Math.min(
    n,
    MAX_SQUAD_SOLDIERS - (q.count[id] as number),
    MAX_SOLDIERS - w.soldierCount,
    w.freeUids.size,
  );
  if (room <= 0) return 0;
  const at = (q.first[id] as number) + (q.count[id] as number);
  moveSoldiers(w, at, at + room, w.soldierCount - at);
  for (let k = orderIndex(w, id) + 1; k < w.squadOrderLen; k++) {
    const t = w.squadOrder[k] as number;
    q.first[t] = (q.first[t] as number) + room;
  }
  initSoldiers(w, id, at, room, q.count[id] as number, hp, x, z, q.facing[id] as number);
  q.count[id] = (q.count[id] as number) + room;
  w.soldierCount += room;
  return room;
}

/**
 * Marks the live soldier at `index` dead: it is swapped to the end of its squad's range, the
 * squad's live count shrinks and its uid goes to the tail of the FIFO ring. The soldier stays
 * in the array (outside every live range) until {@link compactSoldiers}.
 * Returns false when `index` is not a live soldier. Killing a squad's last soldier leaves an
 * alive squad with count 0: the damage system must then call {@link destroySquad}.
 */
export function killSoldier(w: World, index: number): boolean {
  if (index < 0 || index >= w.soldierCount) return false;
  const s = w.soldiers;
  const id = s.squad[index] as number;
  const q = w.squads;
  if (q.alive[id] === 0) return false;
  const first = q.first[id] as number;
  const count = q.count[id] as number;
  if (index < first || index >= first + count) return false; // already dead
  const last = first + count - 1;
  if (index !== last) {
    const fields = w.soldierFields;
    for (let f = 0; f < fields.length; f++) {
      const field = fields[f] as SoldierArray;
      const t = field[index] as number;
      field[index] = field[last] as number;
      field[last] = t;
    }
    // Slots stay 0..count-1 in range order: the survivor moved into the gap takes its place.
    s.slot[index] = index - first;
  }
  ringGive(w.freeUids, s.uid[last] as number);
  q.count[id] = count - 1;
  q.dead[id] = (q.dead[id] as number) + 1;
  w.pendingDead++;
  return true;
}

/**
 * Closes the gaps left by {@link killSoldier} in one linear pass and renumbers formation slots
 * so a squad's slots are always 0..count-1 in range order (ranks close up on deaths).
 * No-op when nothing died.
 */
export function compactSoldiers(w: World): void {
  if (w.pendingDead === 0) return;
  const q = w.squads;
  let write = 0;
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    const count = q.count[id] as number;
    moveSoldiers(w, q.first[id] as number, write, count);
    for (let i = 0; i < count; i++) w.soldiers.slot[write + i] = i;
    q.first[id] = write;
    q.dead[id] = 0;
    write += count;
  }
  w.soldierCount = write;
  w.pendingDead = 0;
}

/**
 * Removes squad `id` and all its soldiers (their uids return to the ring). Later squads
 * shift down. Returns false for a squad that is not alive.
 */
export function destroySquad(w: World, id: number): boolean {
  const q = w.squads;
  if (id < 0 || id >= MAX_SQUADS || q.alive[id] === 0) return false;
  compactSoldiers(w);
  const first = q.first[id] as number;
  const count = q.count[id] as number;
  for (let i = first; i < first + count; i++) ringGive(w.freeUids, w.soldiers.uid[i] as number);
  moveSoldiers(w, first + count, first, w.soldierCount - (first + count));
  const at = orderIndex(w, id);
  for (let k = at + 1; k < w.squadOrderLen; k++) {
    const t = w.squadOrder[k] as number;
    q.first[t] = (q.first[t] as number) - count;
    w.squadOrder[k - 1] = t;
  }
  w.squadOrderLen--;
  w.soldierCount -= count;
  q.alive[id] = 0;
  q.count[id] = 0;
  q.first[id] = 0;
  ringGive(w.freeSquads, id);
  return true;
}

/** Clears the "fresh" flag on every soldier; call after a snapshot has been written. */
export function clearFreshFlags(w: World): void {
  const flags = w.soldiers.flags;
  for (let i = 0; i < w.soldierCount; i++) flags[i] = (flags[i] as number) & ~FLAG_FRESH;
}

/** Lowest free slot of an alive-flag store, or -1. Deterministic. */
function freeSlot(alive: Uint8Array): number {
  for (let i = 0; i < alive.length; i++) if (alive[i] === 0) return i;
  return -1;
}

/** Claims the lowest free structure slot (alive flag set, other fields zeroed), or returns -1. */
export function addStructure(
  w: World,
  kind: number,
  owner: number,
  x: number,
  z: number,
  hp: number,
): number {
  const s = w.structures;
  const i = freeSlot(s.alive);
  if (i < 0) return -1;
  s.alive[i] = 1;
  s.kind[i] = kind;
  s.owner[i] = owner;
  s.posX[i] = x;
  s.posZ[i] = z;
  s.hp[i] = hp;
  s.progress[i] = 0;
  return i;
}

export function removeStructure(w: World, i: number): void {
  w.structures.alive[i] = 0;
}

/** Claims the lowest free shell slot, or returns -1. */
export function addShell(
  w: World,
  kind: number,
  owner: number,
  x: number,
  z: number,
  targetX: number,
  targetZ: number,
  ticksLeft: number,
): number {
  const s = w.shells;
  const i = freeSlot(s.alive);
  if (i < 0) return -1;
  s.alive[i] = 1;
  s.kind[i] = kind;
  s.owner[i] = owner;
  s.posX[i] = x;
  s.posZ[i] = z;
  s.targetX[i] = targetX;
  s.targetZ[i] = targetZ;
  s.ticksLeft[i] = ticksLeft;
  return i;
}

/**
 * Queues a presentation event (see `FxKind` in snapshot.ts). When the queue is full (the sim ran
 * several ticks per snapshot) the oldest half is dropped, so the newest events survive.
 */
export function pushFx(
  w: World,
  kind: number,
  owner: number,
  squad: number,
  arg: number,
  x: number,
  z: number,
  x2 = 0,
  z2 = 0,
): void {
  const f = w.fx;
  if (f.count >= MAX_FX_EVENTS) {
    const half = MAX_FX_EVENTS >> 1;
    f.kind.copyWithin(0, half);
    f.owner.copyWithin(0, half);
    f.squad.copyWithin(0, half);
    f.arg.copyWithin(0, half);
    f.x.copyWithin(0, half);
    f.z.copyWithin(0, half);
    f.x2.copyWithin(0, half);
    f.z2.copyWithin(0, half);
    f.count = MAX_FX_EVENTS - half;
  }
  const i = f.count;
  f.kind[i] = kind;
  f.owner[i] = owner;
  f.squad[i] = squad;
  f.arg[i] = Math.min(65535, Math.max(0, arg));
  f.x[i] = x;
  f.z[i] = z;
  f.x2[i] = x2;
  f.z2[i] = z2;
  f.count = i + 1;
}

export function removeShell(w: World, i: number): void {
  w.shells.alive[i] = 0;
}

/**
 * Checks every structural invariant and returns a description of the first violation, or
 * null. For tests and debug builds: it is not part of the tick.
 */
export function checkWorld(w: World): string | null {
  const q = w.squads;
  const s = w.soldiers;
  if (w.soldierCount < 0 || w.soldierCount > MAX_SOLDIERS) return 'soldierCount out of range';
  // Squad ranges tile [0, soldierCount) in squadOrder order, live part then dead tail.
  let at = 0;
  let live = 0;
  let dead = 0;
  const seenSquad = new Uint8Array(MAX_SQUADS);
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    if (q.alive[id] !== 1) return `squadOrder[${k}] names dead squad ${id}`;
    if (seenSquad[id]) return `squad ${id} listed twice in squadOrder`;
    seenSquad[id] = 1;
    if (q.first[id] !== at) return `squad ${id} starts at ${q.first[id]}, expected ${at}`;
    const c = q.count[id] as number;
    const d = q.dead[id] as number;
    if (c > MAX_SQUAD_SOLDIERS) return `squad ${id} has ${c} soldiers`;
    for (let i = at; i < at + c; i++) {
      if (s.squad[i] !== id) return `soldier ${i} in squad ${id}'s range says squad ${s.squad[i]}`;
      if (s.slot[i] !== i - at) return `soldier ${i} has slot ${s.slot[i]}, expected ${i - at}`;
    }
    at += c + d;
    live += c;
    dead += d;
  }
  if (at !== w.soldierCount)
    return `ranges cover ${at} soldiers, soldierCount is ${w.soldierCount}`;
  if (dead !== w.pendingDead) return `dead tails sum to ${dead}, pendingDead is ${w.pendingDead}`;
  for (let id = 0; id < MAX_SQUADS; id++) {
    if (q.alive[id] === 1 && !seenSquad[id]) return `live squad ${id} missing from squadOrder`;
    if (q.alive[id] === 0 && (q.count[id] !== 0 || q.dead[id] !== 0)) {
      return `dead squad ${id} still has soldiers`;
    }
  }
  // Uids: live soldiers are unique, and live plus free is exactly every uid once.
  const owner = new Uint8Array(MAX_SOLDIERS); // 1 = live soldier, 2 = in the free ring
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    const first = q.first[id] as number;
    for (let i = first; i < first + (q.count[id] as number); i++) {
      const uid = s.uid[i] as number;
      if (owner[uid]) return `uid ${uid} is held by more than one live soldier`;
      owner[uid] = 1;
    }
  }
  const ring = w.freeUids;
  for (let k = 0; k < ring.size; k++) {
    const uid = ring.ids[(ring.head + k) % ring.ids.length] as number;
    if (owner[uid]) return `uid ${uid} is both live and free (or free twice)`;
    owner[uid] = 2;
  }
  if (live + ring.size !== MAX_SOLDIERS) {
    return `live ${live} + free ${ring.size} is not ${MAX_SOLDIERS}`;
  }
  // Squad ids: live plus free is every id once.
  if (w.squadOrderLen + w.freeSquads.size !== MAX_SQUADS) return 'squad id ring out of sync';
  return null;
}
