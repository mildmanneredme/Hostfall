import type { Command } from '../sim/commands';
import type {
  FromWorker,
  InitMessage,
  ProductionCatalog,
  ToWorker,
  UiDelta,
} from '../sim/protocol';
import type { Replay, ReplayCommand } from '../sim/core/replay';
import { SnapshotReader } from '../sim/snapshot';

/**
 * Main-thread end of the sim worker (architecture doc section 2). Commands go out as plain
 * messages; snapshots come back as transferred buffers, are handed to the listener and then
 * returned to the worker's pool straight away. The renderer copies what it needs inside the
 * callback, so a buffer is never held across frames.
 */

export interface SimBridgeOptions {
  readonly seed: number;
  readonly soldiers: number;
  readonly mapId: string;
  readonly scenario?: 'march' | 'swarm' | 'battle' | 'sandbox';
  readonly difficulty?: 'easy' | 'normal' | 'hard';
  /** Sandbox only: the seat the AI plays. */
  readonly aiSeat?: number;
  /** Sandbox only: play these recorded commands back instead of taking orders. */
  readonly playback?: {
    readonly commands: readonly ReplayCommand[];
    readonly checkpoints: readonly (readonly [number, number])[];
  };
  /** Sandbox only: continue a saved match, re-running its log to `ticks` before the player takes over. */
  readonly resume?: {
    readonly commands: readonly ReplayCommand[];
    readonly checkpoints: readonly (readonly [number, number])[];
    readonly ticks: number;
  };
  /** Test hook: per-tick busy-wait in the worker, in milliseconds. */
  readonly slowMs?: number;
}

/** What the worker reports once the scenario is built (the sandbox adds structures and starts). */
export interface ReadyInfo {
  readonly soldiers: number;
  readonly squads: number;
  readonly structures?: readonly { readonly mesh: string; readonly radius: number }[] | undefined;
  readonly seatStarts?: readonly { readonly x: number; readonly z: number }[] | undefined;
  readonly production?: ProductionCatalog | undefined;
}

export type ReplayListener = (replay: Replay, winner: number) => void;

/** An autosave message from the worker: the log gained these entries (see the protocol). */
export type AutosaveMessage = Extract<FromWorker, { type: 'autosave' }>;
export type AutosaveListener = (message: AutosaveMessage) => void;
/** Resume: `fraction` of the saved match re-run so far, or `failed` when it no longer re-runs the same. */
export type ResumeListener = (status: { fraction: number; failed: boolean }) => void;

export type SnapshotListener = (reader: SnapshotReader, ui: UiDelta) => void;

export interface SimBridge {
  /** Resolves with the scenario's real soldier count once the worker has built it. */
  readonly ready: Promise<ReadyInfo>;
  /** Profiler slot names (commands, systems in order, compact), once ready. */
  systemNames(): readonly string[];
  onSnapshot(listener: SnapshotListener): void;
  /** Called once, when a sandbox match is decided, with the whole match. */
  onReplay(listener: ReplayListener): void;
  /** Called with the new part of the running match's log, about every ten seconds of game time. */
  onAutosave(listener: AutosaveListener): void;
  /** Called while a saved match is re-run, and if that fails. */
  onResume(listener: ResumeListener): void;
  send(command: Command): void;
  /** Sends a player order; the worker stamps its tick. */
  order(command: Omit<Command, 'tick'>): void;
  setPaused(paused: boolean): void;
  setSpeed(speed: number): void;
  /** Latest HUD state from the worker, or null before the first snapshot. */
  latest(): UiDelta | null;
  dispose(): void;
}

export function createSimBridge(options: SimBridgeOptions): SimBridge {
  const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
  const listeners: SnapshotListener[] = [];
  const replayListeners: ReplayListener[] = [];
  const autosaveListeners: AutosaveListener[] = [];
  const resumeListeners: ResumeListener[] = [];
  let latest: UiDelta | null = null;
  let systemNames: readonly string[] = [];
  let resolveReady!: (info: ReadyInfo) => void;
  const ready = new Promise<ReadyInfo>((r) => (resolveReady = r));

  function post(message: ToWorker, transfer: Transferable[] = []): void {
    worker.postMessage(message, transfer);
  }

  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const m = event.data;
    if (m.type === 'ready') {
      systemNames = m.systemNames;
      resolveReady({
        soldiers: m.soldiers,
        squads: m.squads,
        structures: m.structures,
        seatStarts: m.seatStarts,
        production: m.production,
      });
      return;
    }
    if (m.type === 'replay') {
      for (const listener of replayListeners) listener(m.replay, m.winner);
      return;
    }
    if (m.type === 'autosave') {
      for (const listener of autosaveListeners) listener(m);
      return;
    }
    if (m.type === 'resumeProgress') {
      const fraction = m.target > 0 ? Math.min(1, m.tick / m.target) : 1;
      for (const listener of resumeListeners) listener({ fraction, failed: false });
      return;
    }
    if (m.type === 'resumeFailed') {
      for (const listener of resumeListeners) listener({ fraction: 0, failed: true });
      return;
    }
    latest = m.ui;
    const reader = new SnapshotReader(m.buffer);
    for (const listener of listeners) listener(reader, m.ui);
    post({ type: 'recycle', buffer: m.buffer }, [m.buffer]);
  };

  const init: InitMessage = {
    type: 'init',
    seed: options.seed,
    scenario: options.scenario ?? 'march',
    soldiers: options.soldiers,
    difficulty: options.difficulty ?? 'normal',
    ...(options.aiSeat === undefined ? {} : { aiSeat: options.aiSeat }),
    mapId: options.mapId,
    ...(options.playback ? { playback: options.playback } : {}),
    ...(options.resume ? { resume: options.resume } : {}),
    slowMs: options.slowMs ?? 0,
  };
  post(init);

  return {
    ready,
    systemNames: () => systemNames,
    onSnapshot: (listener) => void listeners.push(listener),
    onReplay: (listener) => void replayListeners.push(listener),
    onAutosave: (listener) => void autosaveListeners.push(listener),
    onResume: (listener) => void resumeListeners.push(listener),
    send: (command) => post({ type: 'command', command }),
    order: (command) => post({ type: 'command', command: { ...command, tick: 0 }, stamp: true }),
    setPaused: (paused) => post({ type: 'pause', paused }),
    setSpeed: (speed) => post({ type: 'speed', speed }),
    latest: () => latest,
    dispose: () => worker.terminate(),
  };
}
