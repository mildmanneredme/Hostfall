import { createSim, simHash, stepSim, submit, type Sim, type SimOptions } from './tick';

/**
 * Replays (architecture doc section 9): a match is its setup, seed and command log. The
 * recorder also stores the state hash every {@link CHECKPOINT_TICKS} ticks, so a replay
 * that drifts is caught at the first checkpoint instead of at the end.
 */

/** 2: commands carry `at`, the tick they were submitted on. */
export const REPLAY_VERSION = 2;
export const CHECKPOINT_TICKS = 50;

export interface ReplayCommand {
  /** Sim tick at which the command was submitted; the player submits it at the same tick. */
  at: number;
  /** Tick the command executes on. */
  tick: number;
  playerId: number;
  type: number;
  squadIds: number[];
  x: number;
  z: number;
  arg: number;
  flags: number;
}

export interface Replay {
  version: number;
  /** Map id; the caller's setup function builds the initial world from it. */
  map: string;
  seed: number;
  players: number;
  mapX: number;
  mapZ: number;
  /** Accepted commands in submission order. */
  commands: ReplayCommand[];
  /** `[tick, hash]` pairs recorded every CHECKPOINT_TICKS ticks, ascending. */
  checkpoints: [number, number][];
  /** Number of ticks the recorded match ran. */
  ticks: number;
}

export interface Recorder {
  readonly replay: Replay;
  /** Call after every {@link stepSim}: stores a checkpoint when one is due. */
  afterStep(sim: Sim): void;
}

/** Attaches a recorder to `sim`. Runs outside the tick budget (allocates, by design). */
export function startRecording(
  sim: Sim,
  info: { map: string; seed: number; players: number },
): Recorder {
  const replay: Replay = {
    version: REPLAY_VERSION,
    map: info.map,
    seed: info.seed,
    players: info.players,
    mapX: sim.mapX,
    mapZ: sim.mapZ,
    commands: [],
    checkpoints: [],
    ticks: 0,
  };
  sim.onAccepted = (cmd) => {
    replay.commands.push({
      at: sim.world.tick,
      tick: cmd.tick,
      playerId: cmd.playerId,
      type: cmd.type,
      squadIds: Array.from(cmd.squadIds),
      x: cmd.x,
      z: cmd.z,
      arg: cmd.arg,
      flags: cmd.flags,
    });
  };
  return {
    replay,
    afterStep(s) {
      const t = s.world.tick;
      replay.ticks = t;
      if (t % CHECKPOINT_TICKS === 0) replay.checkpoints.push([t, simHash(s)]);
    },
  };
}

export interface ReplayResult {
  readonly sim: Sim;
  readonly hash: number;
  /** First checkpoint tick whose hash differed, or -1 when every checkpoint matched. */
  readonly divergedAt: number;
}

/**
 * Re-simulates `replay`. `setup` builds the initial world and registers systems; it must do
 * exactly what the recording session did. Stops early at the first diverging checkpoint.
 */
export function playReplay(
  replay: Replay,
  setup: (sim: Sim, replay: Replay) => void,
): ReplayResult {
  if (replay.version !== REPLAY_VERSION) {
    throw new Error(`Unsupported replay version ${replay.version}`);
  }
  const options: SimOptions = { seed: replay.seed, mapX: replay.mapX, mapZ: replay.mapZ };
  const sim = createSim(options);
  setup(sim, replay);
  let next = 0;
  let cp = 0;
  let divergedAt = -1;
  while (sim.world.tick < replay.ticks) {
    // Submit each command on the tick it was originally submitted, in recorded order, so
    // the queue sees exactly what it saw during the match (including when it filled up).
    while (
      next < replay.commands.length &&
      (replay.commands[next] as ReplayCommand).at <= sim.world.tick
    ) {
      submit(sim, replay.commands[next] as ReplayCommand);
      next++;
    }
    stepSim(sim);
    const t = sim.world.tick;
    const want = replay.checkpoints[cp];
    if (want && want[0] === t) {
      cp++;
      if (want[1] !== simHash(sim)) {
        divergedAt = t;
        break;
      }
    }
  }
  return { sim, hash: simHash(sim), divergedAt };
}
