/**
 * Command contract (architecture doc sections 2 and 4.3). The main thread sends plain
 * command objects; the sim stamps, validates and applies them. Dependency-free so that
 * input and ui may import it.
 *
 * A command executes on the tick it is stamped with. The bridge stamps `currentTick +
 * INPUT_DELAY_TICKS`, which gives lockstep multiplayer and replays the same hook.
 */

/** Ticks between issuing a command and executing it. */
export const INPUT_DELAY_TICKS = 2;
/** Players per match (owner is a Uint8 and the team palette has eight entries). */
export const MAX_PLAYERS = 8;
/** Squads one command may name. */
export const MAX_COMMAND_SQUADS = 64;

export const CommandType = {
  /** Move to (x, z). `arg` is the final facing in brads, or 0xffff to keep facing. */
  Move: 1,
  /** Stop and hold the current position. */
  Hold: 2,
  /** Fall back to (x, z) ignoring enemies. */
  Retreat: 3,
} as const;
export type CommandTypeId = (typeof CommandType)[keyof typeof CommandType];

/** Highest command type id the sim knows; M4 and the faction commands extend this. */
export const MAX_COMMAND_TYPE = 3;

/** Bit 0 of `flags`: append to the squad's order queue instead of replacing it. */
export const CMD_QUEUE = 1;

export interface Command {
  /** Tick on which the command executes. */
  readonly tick: number;
  readonly playerId: number;
  readonly type: number;
  readonly squadIds: ArrayLike<number>;
  /** Ground position in 1/256 m (Q8), for Move and Retreat. */
  readonly x: number;
  readonly z: number;
  readonly arg: number;
  readonly flags: number;
}

/** Why a command was refused at submission (0 means accepted). */
export const Reject = {
  None: 0,
  BadPlayer: 1,
  BadType: 2,
  BadSquads: 3,
  /** Stamped for a tick that has already run. */
  Late: 4,
  /** Queue full. */
  Full: 5,
  /** At execution: the squad is gone or belongs to another player. */
  NotOwner: 6,
  /** At execution: the target lies outside the map. */
  OutOfMap: 7,
} as const;
export type RejectReason = (typeof Reject)[keyof typeof Reject];
