import type { Command } from './commands';
import type { Replay, ReplayCommand } from './core/replay';

/**
 * Messages between the main thread and the sim worker (architecture doc section 2). Plain
 * data only, so they survive structured cloning. Snapshot buffers move by transfer and come
 * back through `recycle` (a pool of {@link POOL_SIZE}).
 */

export const POOL_SIZE = 3;
export const SPEEDS = [1, 2, 4] as const;
/** Ticks between automatic saves of a running match (10 s of game time at 10 Hz). */
export const AUTOSAVE_TICKS = 100;

export interface InitMessage {
  readonly type: 'init';
  readonly seed: number;
  readonly scenario: 'march' | 'swarm' | 'battle' | 'sandbox';
  readonly soldiers: number;
  /** Skirmish AI level for the battle scenario (normal when absent). */
  readonly difficulty?: 'easy' | 'normal' | 'hard';
  /** Sandbox only: the seat the AI plays (it uses `difficulty`); both seats are human when absent. */
  readonly aiSeat?: number;
  /** Id of a map in `data/maps` (the first map when unknown). */
  readonly mapId: string;
  /**
   * Sandbox only: play a recorded match back instead of taking orders. The commands go in at the
   * ticks they were given; every other setting must be the recorded match's.
   */
  readonly playback?: {
    readonly commands: readonly ReplayCommand[];
    /** The recording's `[tick, hash]` pairs: playback reports when its own state stops matching them. */
    readonly checkpoints: readonly (readonly [number, number])[];
  };
  /**
   * Sandbox only: continue a saved, unfinished match. The worker re-runs the recorded commands
   * as fast as it can without sending snapshots, then hands over to the player at `ticks`
   * (paused). Every other setting must be the saved match's.
   */
  readonly resume?: {
    readonly commands: readonly ReplayCommand[];
    readonly checkpoints: readonly (readonly [number, number])[];
    readonly ticks: number;
  };
  /** Test hook: milliseconds each tick busy-waits, to show the main thread stays responsive. */
  readonly slowMs: number;
}

export type ToWorker =
  | InitMessage
  /**
   * `stamp` asks the worker to set the tick itself (its current tick plus INPUT_DELAY_TICKS),
   * which is what the player's orders use: the main thread only knows the tick of the last
   * snapshot, which can be far behind a busy sim.
   */
  | { readonly type: 'command'; readonly command: Command; readonly stamp?: boolean }
  | { readonly type: 'pause'; readonly paused: boolean }
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'recycle'; readonly buffer: ArrayBuffer };

/** Small per-tick state for the HUD (the "UI delta"). */
export interface UiDelta {
  readonly tick: number;
  readonly soldiers: number;
  readonly squads: number;
  readonly paused: boolean;
  readonly speed: number;
  /** Mean milliseconds per tick over the last second, and the worst tick in that window. */
  readonly tickMsMean: number;
  readonly tickMsMax: number;
  /** Milliseconds the worker spent writing the last snapshot. */
  readonly writeMs: number;
  readonly hash: number;
  /** Playback only: the state no longer matches the recording (it was made by another version of the sim). */
  readonly replayDrifted: boolean;
  /** Match result: -1 undecided, 0 or 1 the winning player, 2 a draw. The battle and sandbox scenarios end. */
  readonly winner: number;
  /**
   * Sandbox scenario only: per player (index = player id), Flux in whole units, Command Points used
   * and the cap. Empty in every other scenario.
   */
  readonly flux: readonly number[];
  readonly cpUsed: readonly number[];
  readonly cpCap: readonly number[];
  /**
   * Sandbox scenario only: flat (squad id, simulation unit type) pairs. The snapshot carries the
   * renderer's slot, which units share; input needs the true kind. Empty in every other scenario.
   */
  readonly squadKinds: readonly number[];
  /**
   * Sandbox scenario only: flat (squad id, {@link AbilityBit} flags) pairs for squads with any
   * ability state to show. Empty in every other scenario.
   */
  readonly squadAbility: readonly number[];
  /**
   * Sandbox scenario only: flat (structure id, squads waiting in its production queue) pairs for
   * structures with a queue. Empty in every other scenario.
   */
  readonly structureQueue: readonly number[];
  /** Moving average of milliseconds per profiler slot, in the order of `ready.systemNames`. */
  readonly systemMs: readonly number[];
}

/**
 * What the production panel needs to know about a match's units and structures, sent once in
 * `ready` (sandbox only). `units` is indexed by sim unit type, `structures` by structure kind.
 */
export interface ProductionCatalog {
  readonly units: readonly {
    readonly name: string;
    readonly cost: number;
    readonly cp: number;
    /** The `AbilityKind` code in each of the unit's two ability slots (0 none, 1 brace, 2 volley, 3 deploy). */
    readonly abilities: readonly number[];
  }[];
  readonly structures: readonly {
    readonly name: string;
    /** Sim unit types the structure can train. */
    readonly trains: readonly number[];
  }[];
}

export type FromWorker =
  | {
      /**
       * Sandbox only, about every {@link AUTOSAVE_TICKS} ticks and whenever the match is paused: what
       * the recorder has gained since the last one. `fromCommand` and `fromCheckpoint` say where the
       * new entries start in the log, so a repeated message replaces rather than duplicates.
       */
      readonly type: 'autosave';
      readonly head: {
        readonly version: number;
        readonly map: string;
        readonly seed: number;
        readonly players: number;
        readonly mapX: number;
        readonly mapZ: number;
      };
      readonly fromCommand: number;
      readonly commands: readonly ReplayCommand[];
      readonly fromCheckpoint: number;
      readonly checkpoints: readonly (readonly [number, number])[];
      readonly ticks: number;
    }
  | {
      /** While a saved match is being re-run: how far it has got. */
      readonly type: 'resumeProgress';
      readonly tick: number;
      readonly target: number;
    }
  | {
      /** The saved match no longer re-runs to the same state (the sim changed since it was saved). */
      readonly type: 'resumeFailed';
      readonly tick: number;
    }
  | {
      /** Sent once, the tick a sandbox match is decided: the whole match as a replay. */
      readonly type: 'replay';
      readonly replay: Replay;
      readonly winner: number;
    }
  | {
      readonly type: 'ready';
      readonly soldiers: number;
      readonly squads: number;
      /** Profiler slot names: commands, each system in order, compact. */
      readonly systemNames: readonly string[];
      /**
       * Sandbox only: the match's structure kinds in the order the snapshot numbers them (mesh
       * name and footprint radius in metres), and each seat's start in metres.
       */
      readonly structures?:
        readonly { readonly mesh: string; readonly radius: number }[] | undefined;
      readonly seatStarts?: readonly { readonly x: number; readonly z: number }[] | undefined;
      readonly production?: ProductionCatalog | undefined;
    }
  | {
      readonly type: 'snapshot';
      readonly buffer: ArrayBuffer;
      readonly tick: number;
      readonly ui: UiDelta;
    };
