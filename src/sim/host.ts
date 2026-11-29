import {
  createSnapshotBuffer,
  MAX_FX,
  MAX_SOLDIERS,
  MAX_STRUCTURE_RECORDS,
  SnapshotWriter,
} from './snapshot';
import {
  CHECKPOINT_TICKS,
  clearFreshFlags,
  createSim,
  enableProfiler,
  simHash,
  startRecording,
  stepSim,
  submit,
  type Recorder,
  type ReplayCommand,
  writeWorldSnapshot,
} from './core';
import { INPUT_DELAY_TICKS } from './commands';
import { MAPS } from '../data/maps';
import { buildNavGrid } from './nav/grid';
import { createMovement, registerMovement } from './nav/movement';
import { setupMarch } from './scenarios/march';
import { setupBattle } from './scenarios/battle';
import { productionCatalog, setupSandbox } from './scenarios/sandbox';
import { setupSwarm } from './scenarios/swarm';
import { FLUX_SCALE, MatchResult, writeStructureSnapshot, type Economy } from './economy';
import {
  AUTOSAVE_TICKS,
  POOL_SIZE,
  SPEEDS,
  type FromWorker,
  type ProductionCatalog,
  type ToWorker,
  type UiDelta,
} from './protocol';
import { abilityBits } from './combat/abilities';
import type { Combat } from './combat';
import type { Sim } from './core';
import type { World } from './core/world';

/**
 * The worker's brain, separate from the `self.onmessage` wiring so it can be driven from
 * tests with a fake clock. It owns the sim and the snapshot buffer pool; the worker entry
 * (`worker.ts`) only forwards messages and calls {@link SimHost.pump} on a timer.
 */

const TICK_MS = 100;
/** Ticks run per pump at most; beyond this the backlog is dropped (the sim falls behind real time). */
const MAX_CATCHUP = 8;
/** Milliseconds a pump may spend on catch-up ticks after its first. */
const PUMP_BUDGET_MS = 40;
/** Milliseconds a pump spends re-running a saved match before it looks at its messages again. */
const RESUME_BUDGET_MS = 30;

export type Post = (message: FromWorker, transfer: ArrayBuffer[]) => void;

/** The battle ends when a side has no squads left: its rival wins, or 2 when both are gone. */
function matchWinner(w: World): number {
  let a = 0;
  let b = 0;
  for (let k = 0; k < w.squadOrderLen; k++) {
    if (w.squads.owner[w.squadOrder[k] as number] === 0) a++;
    else b++;
  }
  if (a > 0 && b > 0) return -1;
  return a > 0 ? 0 : b > 0 ? 1 : 2;
}

export class SimHost {
  private sim: Sim | null = null;
  private paused = false;
  /** A pause or speed change the HUD has not been told about yet. */
  private statePending = false;
  private speed = 1;
  private slowMs = 0;
  private battle = false;
  private nextAt = 0;
  private readonly pool: ArrayBuffer[] = [];
  private writeMs = 0;
  // One-second window of tick timings.
  private windowStart = 0;
  private windowSum = 0;
  private windowTicks = 0;
  private windowMax = 0;
  private meanMs = 0;
  private maxMs = 0;
  private readonly delta = {
    tick: 0,
    soldiers: 0,
    squads: 0,
    paused: false,
    speed: 1,
    tickMsMean: 0,
    tickMsMax: 0,
    writeMs: 0,
    hash: 0,
    replayDrifted: false,
    winner: -1,
    flux: [] as number[],
    cpUsed: [] as number[],
    cpCap: [] as number[],
    squadKinds: [] as number[],
    squadAbility: [] as number[],
    structureQueue: [] as number[],
  };
  /** Sandbox scenario: the economy, and the sim unit type to snapshot type map. */
  private econ: Economy | null = null;
  /** Sandbox: records the match until it is decided, then sends it once. */
  private recorder: Recorder | null = null;
  /** Playback: the recorded commands, and how many have gone in. */
  private playback: readonly ReplayCommand[] | null = null;
  private playNext = 0;
  private playChecks: readonly (readonly [number, number])[] = [];
  private drifted = false;
  /** Resume: the tick the saved match reached; -1 when not resuming (or once caught up). */
  private resumeTarget = -1;
  /** How much of the recorder's log the last autosave message already carried. */
  private savedCommands = 0;
  private savedCheckpoints = 0;
  private lastSavedTicks = -1;
  private lastAutosaveTick = 0;
  private combat: Combat | null = null;
  private typeMap: Uint8Array | null = null;

  constructor(
    private readonly post: Post,
    private readonly now: () => number,
  ) {}

  handle(message: ToWorker): void {
    switch (message.type) {
      case 'init': {
        const map = MAPS.find((m) => m.id === message.mapId) ?? (MAPS[0] as (typeof MAPS)[number]);
        const mapSize = map.cells * map.cellM;
        const sim = createSim({ seed: message.seed, mapX: mapSize * 256, mapZ: mapSize * 256 });
        const mv = createMovement(buildNavGrid(map), MAX_SOLDIERS);
        registerMovement(sim, mv);
        this.econ = null;
        this.typeMap = null;
        this.recorder = null;
        this.playback = null;
        this.playChecks = [];
        this.drifted = false;
        this.playNext = 0;
        this.resumeTarget = -1;
        this.savedCommands = 0;
        this.savedCheckpoints = 0;
        this.lastSavedTicks = -1;
        this.lastAutosaveTick = 0;
        this.delta.winner = -1;
        this.delta.flux.length = 0;
        this.delta.cpUsed.length = 0;
        this.delta.cpCap.length = 0;
        this.delta.squadKinds.length = 0;
        this.delta.squadAbility.length = 0;
        this.delta.structureQueue.length = 0;
        this.combat = null;
        let info: { squads: number; soldiers: number };
        let structures: { mesh: string; radius: number }[] | undefined;
        let seatStarts: { x: number; z: number }[] | undefined;
        let production: ProductionCatalog | undefined;
        if (message.scenario === 'sandbox') {
          const sandbox = setupSandbox(
            sim,
            mv,
            map,
            message.soldiers,
            message.aiSeat === undefined
              ? []
              : [{ seat: message.aiSeat, difficulty: message.difficulty ?? 'normal' }],
          );
          this.econ = sandbox.econ;
          this.combat = sandbox.combat;
          this.typeMap = sandbox.typeMap;
          info = sandbox;
          structures = sandbox.defs.structures.map((d) => ({
            mesh: d.render.mesh,
            radius: d.radius / 256,
          }));
          seatStarts = sandbox.seatStarts.map((p) => ({ x: p.x, z: p.z }));
          production = productionCatalog(sandbox.defs);
        } else if (message.scenario === 'swarm') {
          info = setupSwarm(sim, mv, message.soldiers, mapSize);
        } else if (message.scenario === 'battle') {
          info = setupBattle(
            sim,
            mv,
            map,
            message.soldiers,
            mapSize,
            message.difficulty ?? 'normal',
          );
        } else {
          info = setupMarch(sim, mv, message.soldiers, mapSize);
        }
        this.battle = message.scenario === 'battle';
        if (message.scenario === 'sandbox') {
          if (message.playback) {
            this.playback = message.playback.commands;
            this.playChecks = message.playback.checkpoints;
          } else {
            this.recorder = startRecording(sim, { map: map.id, seed: message.seed, players: 2 });
            if (message.resume) {
              // The recorder re-records the same log while the saved one is fed back in.
              this.playback = message.resume.commands;
              this.playChecks = message.resume.checkpoints;
              this.resumeTarget = message.resume.ticks;
            }
          }
        }
        const profiler = enableProfiler(sim, this.now);
        this.sim = sim;
        this.slowMs = message.slowMs;
        this.nextAt = 0;
        this.pool.length = 0;
        for (let i = 0; i < POOL_SIZE; i++)
          this.pool.push(createSnapshotBuffer(MAX_SOLDIERS, MAX_FX, MAX_STRUCTURE_RECORDS));
        this.post(
          {
            type: 'ready',
            soldiers: info.soldiers,
            squads: info.squads,
            systemNames: profiler.names.slice(),
            structures,
            seatStarts,
            production,
          },
          [],
        );
        break;
      }
      case 'command':
        // A replay plays its own orders; the player's are ignored.
        if (this.sim && !this.playback) {
          const cmd = message.stamp
            ? { ...message.command, tick: this.sim.world.tick + INPUT_DELAY_TICKS }
            : message.command;
          submit(this.sim, cmd);
        }
        break;
      case 'pause':
        this.paused = message.paused;
        this.statePending = true;
        this.nextAt = 0;
        break;
      case 'speed':
        if ((SPEEDS as readonly number[]).includes(message.speed)) {
          this.speed = message.speed;
          this.statePending = true;
        }
        break;
      case 'recycle':
        if (this.pool.length < POOL_SIZE) this.pool.push(message.buffer);
        break;
    }
  }

  /** Current tick of the sim, or -1 before init. */
  get tick(): number {
    return this.sim ? this.sim.world.tick : -1;
  }

  /** Runs the ticks that are due and sends one snapshot for them. Call every few milliseconds. */
  pump(): void {
    const sim = this.sim;
    if (!sim) return;
    if (this.resumeTarget >= 0) {
      this.catchUp(sim);
      return;
    }
    const t = this.now();
    if (this.paused) {
      this.nextAt = 0;
      // Publish the paused state once, without advancing the sim, so the HUD can show it.
      if (this.statePending) {
        this.statePending = false;
        this.sendAutosave(sim);
        this.sendSnapshot();
      }
      return;
    }
    if (this.nextAt === 0) this.nextAt = t;
    const step = TICK_MS / this.speed;
    let ran = 0;
    // At least one tick per pump, then catch up only while the pump stays short, so a slow
    // sim still reads its messages (commands, pause) between ticks.
    while (
      this.nextAt <= t &&
      ran < MAX_CATCHUP &&
      (ran === 0 || this.now() - t < PUMP_BUDGET_MS)
    ) {
      const t0 = this.now();
      this.feedPlayback(sim);
      stepSim(sim);
      this.recorder?.afterStep(sim);
      this.checkDrift(sim);
      if (this.slowMs > 0) while (this.now() - t0 < this.slowMs) /* busy wait */ ;
      this.recordTick(this.now() - t0, t);
      this.nextAt += step;
      ran++;
    }
    if (this.nextAt <= t) this.nextAt = t + step; // too far behind: drop the backlog
    if (ran > 0) {
      if (this.recorder && sim.world.tick - this.lastAutosaveTick >= AUTOSAVE_TICKS)
        this.sendAutosave(sim);
      this.sendSnapshot();
    }
  }

  /**
   * Resume: re-runs the saved match without snapshots, a slice per pump, then hands over to the
   * player paused at the saved tick. A hash that stops matching the save's checkpoints means the
   * sim has changed since; the resume is abandoned.
   */
  private catchUp(sim: Sim): void {
    const t0 = this.now();
    const target = this.resumeTarget;
    while (sim.world.tick < target && this.now() - t0 < RESUME_BUDGET_MS) {
      this.feedPlayback(sim);
      stepSim(sim);
      this.recorder?.afterStep(sim);
      this.checkDrift(sim);
      if (this.drifted) {
        this.resumeTarget = -1;
        this.playback = null;
        this.recorder = null;
        sim.onAccepted = null;
        this.paused = true; // nothing to play: the page offers to discard the save
        this.post({ type: 'resumeFailed', tick: sim.world.tick }, []);
        return;
      }
    }
    if (sim.world.tick < target) {
      this.post({ type: 'resumeProgress', tick: sim.world.tick, target }, []);
      return;
    }
    // Orders given on the very tick the save was taken still have to go in.
    this.feedPlayback(sim);
    this.playback = null;
    this.playChecks = [];
    this.resumeTarget = -1;
    this.paused = true;
    this.statePending = true;
    this.nextAt = 0;
    this.lastAutosaveTick = sim.world.tick;
  }

  /** Sends what the recorder has gained since the last autosave message (nothing: no message). */
  private sendAutosave(sim: Sim): void {
    const rec = this.recorder;
    if (!rec) return;
    const r = rec.replay;
    this.lastAutosaveTick = sim.world.tick;
    if (
      r.commands.length === this.savedCommands &&
      r.checkpoints.length === this.savedCheckpoints &&
      r.ticks === this.lastSavedTicks
    )
      return;
    this.lastSavedTicks = r.ticks;
    this.post(
      {
        type: 'autosave',
        head: {
          version: r.version,
          map: r.map,
          seed: r.seed,
          players: r.players,
          mapX: r.mapX,
          mapZ: r.mapZ,
        },
        fromCommand: this.savedCommands,
        commands: r.commands.slice(this.savedCommands),
        fromCheckpoint: this.savedCheckpoints,
        checkpoints: r.checkpoints.slice(this.savedCheckpoints),
        ticks: r.ticks,
      },
      [],
    );
    this.savedCommands = r.commands.length;
    this.savedCheckpoints = r.checkpoints.length;
  }

  /** Playback: at each checkpoint of the recording, compare the state hash and remember a mismatch. */
  private checkDrift(sim: Sim): void {
    if (!this.playback || this.drifted) return;
    const t = sim.world.tick;
    if (t % CHECKPOINT_TICKS !== 0) return;
    const want = this.playChecks[t / CHECKPOINT_TICKS - 1];
    if (want && want[0] === t && want[1] !== simHash(sim)) this.drifted = true;
  }

  /** Submits the recorded commands that were given on this tick, as the match did. */
  private feedPlayback(sim: Sim): void {
    const list = this.playback;
    if (!list) return;
    while (
      this.playNext < list.length &&
      (list[this.playNext] as ReplayCommand).at <= sim.world.tick
    ) {
      submit(sim, list[this.playNext] as ReplayCommand);
      this.playNext++;
    }
  }

  private recordTick(ms: number, t: number): void {
    if (this.windowStart === 0) this.windowStart = t;
    this.windowSum += ms;
    this.windowTicks++;
    if (ms > this.windowMax) this.windowMax = ms;
    if (t - this.windowStart >= 1000) {
      this.meanMs = this.windowSum / this.windowTicks;
      this.maxMs = this.windowMax;
      this.windowStart = t;
      this.windowSum = 0;
      this.windowTicks = 0;
      this.windowMax = 0;
    }
  }

  private sendSnapshot(): void {
    const sim = this.sim;
    const buffer = this.pool.pop();
    // The main thread still holds every buffer: skip this snapshot, the sim carries on and
    // fresh flags stay set until one is delivered.
    if (!sim || !buffer) return;
    const t0 = this.now();
    // A transferred buffer is a new object each trip, so its DataView cannot be reused.
    const writer = new SnapshotWriter(buffer, MAX_FX, MAX_STRUCTURE_RECORDS);
    writeWorldSnapshot(sim.world, writer, this.typeMap);
    if (this.econ) writeStructureSnapshot(sim.world, this.econ, writer);
    writer.finish();
    clearFreshFlags(sim.world);
    this.writeMs = this.now() - t0;
    const d = this.delta;
    d.tick = sim.world.tick;
    d.soldiers = sim.world.soldierCount;
    d.squads = sim.world.squadOrderLen;
    d.paused = this.paused;
    d.speed = this.speed;
    // Completed one-second window plus the partial one in progress, so a short run reports too.
    const ticks = this.windowTicks;
    d.tickMsMean =
      ticks > 0 && this.meanMs === 0
        ? this.windowSum / ticks
        : ticks > 0
          ? (this.meanMs + this.windowSum / ticks) / 2
          : this.meanMs;
    d.tickMsMax = Math.max(this.maxMs, this.windowMax);
    d.writeMs = this.writeMs;
    d.replayDrifted = this.drifted;
    d.hash = sim.world.tick % 50 === 0 ? simHash(sim) : d.hash;
    if (this.battle && d.winner < 0 && sim.world.tick > 20) d.winner = matchWinner(sim.world);
    const econ = this.econ;
    if (econ) {
      // The economy's own result, in the host's encoding (2 is a draw).
      if (d.winner < 0 && econ.winner !== MatchResult.Undecided) {
        d.winner = econ.winner === MatchResult.Draw ? 2 : econ.winner;
      }
      for (let p = 0; p < econ.players; p++) {
        d.flux[p] = Math.trunc((econ.flux[p] as number) / FLUX_SCALE);
        d.cpUsed[p] = econ.cpUsed[p] as number;
        d.cpCap[p] = econ.cpCap[p] as number;
      }
      const w = sim.world;
      d.squadKinds.length = 0;
      for (let k = 0; k < w.squadOrderLen; k++) {
        const id = w.squadOrder[k] as number;
        d.squadKinds.push(id, w.squads.unitType[id] as number);
      }
      d.structureQueue.length = 0;
      const alive = w.structures.alive;
      for (let i = 0; i < alive.length; i++) {
        const n = econ.queueLen[i] as number;
        if (alive[i] === 1 && n > 0) d.structureQueue.push(i, n);
      }
      const c = this.combat;
      d.squadAbility.length = 0;
      if (c) {
        for (let k = 0; k < w.squadOrderLen; k++) {
          const id = w.squadOrder[k] as number;
          const bits = abilityBits(c, w.tick, id, w.squads.unitType[id] as number);
          if (bits !== 0) d.squadAbility.push(id, bits);
        }
      }
    }
    if (this.recorder && d.winner >= 0) {
      this.post({ type: 'replay', replay: this.recorder.replay, winner: d.winner }, []);
      sim.onAccepted = null;
      this.recorder = null;
    }
    const ui: UiDelta = { ...d, systemMs: sim.profiler ? sim.profiler.mean.slice() : [] };
    this.post({ type: 'snapshot', buffer, tick: sim.world.tick, ui }, [buffer]);
  }
}
