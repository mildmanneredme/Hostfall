import {
  CMD_QUEUE,
  CommandType,
  FRONTAGE_FLAG_SHIFT,
  STANCE_COUNT,
  MAX_COMMAND_SQUADS,
  MAX_COMMAND_TYPE,
  MAX_PLAYERS,
  Reject,
  type Command,
  type RejectReason,
} from '../commands';
import { FORMATION_COUNT } from '../nav/formation';
import { ORDER_RING, MAX_SQUADS, type World } from './world';

/**
 * Fixed-capacity command queue in typed arrays. Commands are copied in on submission and
 * applied in canonical order on their tick: by player id, then arrival order. Applying
 * allocates nothing.
 */

export const COMMAND_CAPACITY = 512;

export type CommandExtension = (
  w: World,
  type: number,
  player: number,
  squads: Uint16Array,
  base: number,
  n: number,
  x: number,
  z: number,
  arg: number,
  flags: number,
) => boolean;

export interface CommandQueue {
  used: Uint8Array;
  /** Arrival number of each entry; orders commands within a player. */
  seq: Uint32Array;
  tick: Uint32Array;
  player: Uint8Array;
  type: Uint8Array;
  flags: Uint8Array;
  arg: Uint16Array;
  x: Int32Array;
  z: Int32Array;
  squadCount: Uint8Array;
  /** MAX_COMMAND_SQUADS ids per entry. */
  squads: Uint16Array;
  /** Next slot to try, so entries are reused in a rolling order. */
  cursor: number;
  nextSeq: number;
  pending: number;
  /**
   * Executes the commands the core does not know (Train, Rally, CancelTrain, Build): the economy
   * installs it. `squads[base .. base + n)` are the ids named by the command.
   */
  extension: CommandExtension | null;
  /**
   * Squads for which this returns true take no player orders (the economy installs it for
   * Convoys, whose only order is Halt). Scripted systems use {@link giveOrder} and are unaffected.
   */
  locked: ((w: World, id: number) => boolean) | null;
  /** Counts per {@link Reject} reason since creation (applied-stage and submit-stage). */
  rejected: Uint32Array;
  applied: number;
}

function isInt32(v: number): boolean {
  return Number.isInteger(v) && v >= -2147483648 && v <= 2147483647;
}

function bump(q: CommandQueue, r: number): void {
  q.rejected[r] = (q.rejected[r] as number) + 1;
}

export function createCommandQueue(): CommandQueue {
  return {
    used: new Uint8Array(COMMAND_CAPACITY),
    seq: new Uint32Array(COMMAND_CAPACITY),
    tick: new Uint32Array(COMMAND_CAPACITY),
    player: new Uint8Array(COMMAND_CAPACITY),
    type: new Uint8Array(COMMAND_CAPACITY),
    flags: new Uint8Array(COMMAND_CAPACITY),
    arg: new Uint16Array(COMMAND_CAPACITY),
    x: new Int32Array(COMMAND_CAPACITY),
    z: new Int32Array(COMMAND_CAPACITY),
    squadCount: new Uint8Array(COMMAND_CAPACITY),
    squads: new Uint16Array(COMMAND_CAPACITY * MAX_COMMAND_SQUADS),
    cursor: 0,
    nextSeq: 0,
    pending: 0,
    extension: null,
    locked: null,
    rejected: new Uint32Array(16),
    applied: 0,
  };
}

/**
 * Validates the shape of `cmd` and queues it for `cmd.tick`. Returns {@link Reject.None}
 * when queued. Ownership and map bounds are checked again when the command executes,
 * because squads can die in between.
 */
export function submitCommand(q: CommandQueue, w: World, cmd: Command): RejectReason {
  const fail = (r: RejectReason): RejectReason => {
    bump(q, r);
    return r;
  };
  if (!Number.isInteger(cmd.playerId) || cmd.playerId < 0 || cmd.playerId >= MAX_PLAYERS) {
    return fail(Reject.BadPlayer);
  }
  if (!Number.isInteger(cmd.type) || cmd.type < 1 || cmd.type > MAX_COMMAND_TYPE) {
    return fail(Reject.BadType);
  }
  const n = cmd.squadIds.length;
  if (n < 1 || n > MAX_COMMAND_SQUADS) return fail(Reject.BadSquads);
  for (let i = 0; i < n; i++) {
    const id = cmd.squadIds[i] as number;
    if (!Number.isInteger(id) || id < 0 || id >= MAX_SQUADS) return fail(Reject.BadSquads);
  }
  if (!Number.isInteger(cmd.tick) || cmd.tick < w.tick) return fail(Reject.Late);
  // Must fit the Int32 storage, or narrowing could turn an out-of-map target into a valid one.
  if (!isInt32(cmd.x) || !isInt32(cmd.z)) return fail(Reject.OutOfMap);
  if (q.pending >= COMMAND_CAPACITY) return fail(Reject.Full);

  let slot = q.cursor;
  while (q.used[slot] === 1) slot = (slot + 1) % COMMAND_CAPACITY;
  q.cursor = (slot + 1) % COMMAND_CAPACITY;
  q.used[slot] = 1;
  q.seq[slot] = q.nextSeq++;
  q.pending++;
  q.tick[slot] = cmd.tick;
  q.player[slot] = cmd.playerId;
  q.type[slot] = cmd.type;
  q.flags[slot] = cmd.flags & 0xff;
  q.arg[slot] = cmd.arg & 0xffff;
  q.x[slot] = cmd.x;
  q.z[slot] = cmd.z;
  q.squadCount[slot] = n;
  const base = slot * MAX_COMMAND_SQUADS;
  for (let i = 0; i < n; i++) q.squads[base + i] = cmd.squadIds[i] as number;
  return Reject.None;
}

/** Appends or replaces a squad's orders (also used by scripted systems). Returns false when the ring is full. */
export function giveOrder(
  w: World,
  id: number,
  kind: number,
  x: number,
  z: number,
  arg: number,
  queue: boolean,
): boolean {
  const s = w.squads;
  if (!queue) {
    s.orderHead[id] = 0;
    s.orderLen[id] = 0;
  }
  const len = s.orderLen[id] as number;
  if (len >= ORDER_RING) return false;
  const at = id * ORDER_RING + (((s.orderHead[id] as number) + len) % ORDER_RING);
  s.orderKind[at] = kind;
  s.orderX[at] = x;
  s.orderZ[at] = z;
  s.orderArg[at] = arg;
  s.orderLen[id] = len + 1;
  return true;
}

/**
 * System 1 of the tick: executes every command stamped for `w.tick`, player by player,
 * in arrival order within a player. Entries stamped earlier than now are discarded.
 * `mapX` and `mapZ` are the map extents in Q8 metres.
 */
export function applyCommands(q: CommandQueue, w: World, mapX: number, mapZ: number): void {
  if (q.pending === 0) return;
  for (let p = 0; p < MAX_PLAYERS; p++) {
    let last = -1;
    for (;;) {
      // The due entry of player p with the lowest arrival number above `last`.
      let best = -1;
      for (let e = 0; e < COMMAND_CAPACITY; e++) {
        if (q.used[e] === 0 || q.player[e] !== p || q.tick[e] !== w.tick) continue;
        const sq = q.seq[e] as number;
        if (sq > last && (best < 0 || sq < (q.seq[best] as number))) best = e;
      }
      if (best < 0) break;
      last = q.seq[best] as number;
      executeEntry(q, w, best, mapX, mapZ);
      q.used[best] = 0;
      q.pending--;
    }
  }
  // Drop anything left over that is already in the past.
  if (q.pending > 0) {
    for (let e = 0; e < COMMAND_CAPACITY; e++) {
      if (q.used[e] === 1 && (q.tick[e] as number) <= w.tick) {
        q.used[e] = 0;
        q.pending--;
        bump(q, Reject.Late);
      }
    }
  }
}

function executeEntry(q: CommandQueue, w: World, e: number, mapX: number, mapZ: number): void {
  const type = q.type[e] as number;
  const needsTarget =
    type !== CommandType.Hold &&
    type !== CommandType.Stance &&
    type !== CommandType.Formation &&
    type !== CommandType.Train &&
    type !== CommandType.CancelTrain &&
    type !== CommandType.Halt &&
    type !== CommandType.Ability;
  const x = q.x[e] as number;
  const z = q.z[e] as number;
  if (needsTarget && (x < 0 || z < 0 || x > mapX || z > mapZ)) {
    bump(q, Reject.OutOfMap);
    return;
  }
  const queue = ((q.flags[e] as number) & CMD_QUEUE) !== 0;
  const n = q.squadCount[e] as number;
  const base = e * MAX_COMMAND_SQUADS;
  if (type > CommandType.Face) {
    const ok =
      q.extension !== null &&
      q.extension(
        w,
        type,
        q.player[e] as number,
        q.squads,
        base,
        n,
        x,
        z,
        q.arg[e] as number,
        q.flags[e] as number,
      );
    if (ok) q.applied++;
    else bump(q, Reject.BadType);
    return;
  }
  for (let i = 0; i < n; i++) {
    const id = q.squads[base + i] as number;
    if (w.squads.alive[id] === 0 || w.squads.owner[id] !== q.player[e]) {
      bump(q, Reject.NotOwner);
      continue;
    }
    if (q.locked !== null && q.locked(w, id)) {
      bump(q, Reject.BadType);
      continue;
    }
    const arg = q.arg[e] as number;
    const sq = w.squads;
    switch (type) {
      case CommandType.Stance:
        if (arg >= STANCE_COUNT) bump(q, Reject.BadType);
        else {
          sq.stance[id] = arg;
          q.applied++;
        }
        break;
      case CommandType.Formation:
        if (arg >= FORMATION_COUNT) bump(q, Reject.BadType);
        else {
          sq.formation[id] = arg;
          sq.frontage[id] = 0;
          q.applied++;
        }
        break;
      default:
        if (!queue) {
          sq.frontage[id] =
            type === CommandType.Face ? ((q.flags[e] as number) >> FRONTAGE_FLAG_SHIFT) & 0x7f : 0;
        }
        if (giveOrder(w, id, type, x, z, arg, queue)) q.applied++;
    }
  }
}
