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
  /** Move to (x, z), fighting anything met on the way. `arg` as for Move. */
  AttackMove: 4,
  /** Set the stance named by `arg` (a {@link Stance}). Takes effect at once; x and z are ignored. */
  Stance: 5,
  /** Set the formation named by `arg`. Takes effect at once; x and z are ignored. */
  Formation: 6,
  /**
   * Face-drag: move to (x, z), the start of the drag, and finish facing `arg` brads (the front
   * runs across the drag).
   * Frontage (the line's length in {@link FRONTAGE_UNIT_Q8} steps, 0 for the natural width) is
   * carried in bits 1 to 7 of `flags`; see {@link frontageFlags}.
   */
  Face: 7,
  /**
   * Structure commands carry the structure index in `squadIds[0]`. Train: queue one squad of unit
   * type `arg` at the structure. Rally: finished squads walk to (x, z). CancelTrain: remove the
   * last queued squad and refund it.
   */
  Train: 8,
  Rally: 9,
  CancelTrain: 10,
  /** Build structure kind `arg` at (x, z): the named builder squads walk there and finish it. */
  Build: 11,
  /** Halt or resume the named Convoy squads (they are otherwise not directly orderable). */
  Halt: 12,
  /**
   * Use the ability in slot `arg` (0 or 1) of the named squads' unit definition: Brace and Deploy
   * toggle, Volley fires once and then recharges. x and z are ignored.
   */
  Ability: 13,
} as const;
export type CommandTypeId = (typeof CommandType)[keyof typeof CommandType];

/** Highest command type id the sim knows; M4 and the faction commands extend this. */
export const MAX_COMMAND_TYPE = 13;

/** Bit 0 of `flags`: append to the squad's order queue instead of replacing it. */
export const CMD_QUEUE = 1;

/** Stances (docs/01 section 3). Aggressive chases, Hold fights in place, Skirmish kites. */
export const Stance = { Aggressive: 0, Hold: 1, Skirmish: 2, Passive: 3 } as const;
export type StanceId = (typeof Stance)[keyof typeof Stance];
export const STANCE_COUNT = 4;

/** Frontage is stored in steps of 2 m (Q8), in bits 1 to 7 of `flags`: 0 to 254 m. */
export const FRONTAGE_UNIT_Q8 = 512;
export const FRONTAGE_MAX_STEPS = 127;
export const FRONTAGE_FLAG_SHIFT = 1;

/** The `flags` bits for a frontage of `metres` (clamped; 0 means the formation's natural width). */
export function frontageFlags(metres: number): number {
  const steps = Math.max(0, Math.min(FRONTAGE_MAX_STEPS, Math.round(metres / 2)));
  return steps << FRONTAGE_FLAG_SHIFT;
}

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
