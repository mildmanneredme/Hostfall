import type { Command, RejectReason } from '../commands';
import {
  applyCommands,
  createCommandQueue,
  submitCommand,
  type CommandQueue,
} from './commandQueue';
import { hashWorld } from './hash';
import { compactSoldiers, createWorld, type World } from './world';

/**
 * The tick loop (architecture doc 4.3). Systems run in a fixed order every tick; commands
 * due this tick are always applied first. A system is `(world, tick) => void`.
 */

/** Tick rate in Hz. */
export const TICK_RATE = 10;

/** Phases in execution order. A system names its phase; within one, registration order. */
export const Phase = {
  Ai: 2,
  Economy: 3,
  Production: 4,
  Orders: 5,
  Pathing: 6,
  Movement: 7,
  Targeting: 8,
  Damage: 9,
  FactionState: 10,
  Vision: 11,
  WinCheck: 12,
} as const;
export type PhaseId = (typeof Phase)[keyof typeof Phase];

export type System = (world: World, tick: number) => void;

export interface RegisteredSystem {
  readonly name: string;
  readonly phase: number;
  readonly run: System;
}

export interface SimOptions {
  readonly seed: number;
  /** Map extents in Q8 metres, for command validation. */
  readonly mapX: number;
  readonly mapZ: number;
}

/**
 * Per-system timing for the debug overlay. The clock is injected (the worker passes
 * `performance.now`), so the sim itself never reads wall-clock time. Slot 0 is command
 * application, slots 1..n the systems in execution order, slot n+1 the end-of-tick compaction.
 */
export interface Profiler {
  readonly now: () => number;
  /** Slot names, filled by {@link enableProfiler} and refreshed when systems register. */
  names: string[];
  /** Milliseconds of the last tick per slot. */
  last: number[];
  /** Exponential moving average per slot (alpha 0.1). */
  mean: number[];
  /** Worst tick per slot since the last {@link resetProfilerMax}. */
  max: number[];
  /** Whole-tick milliseconds: last, average, worst. */
  tickLast: number;
  tickMean: number;
  tickMax: number;
}

export interface Sim {
  readonly world: World;
  readonly queue: CommandQueue;
  readonly mapX: number;
  readonly mapZ: number;
  /** Systems in execution order (phase, then registration). */
  readonly systems: RegisteredSystem[];
  /** Called with each accepted command at submission; the replay recorder hooks here. */
  onAccepted: ((cmd: Command) => void) | null;
  profiler: Profiler | null;
  /**
   * State that lives outside the World (a system's own typed arrays) joins the hash through
   * these: each takes the running hash and returns it mixed with that state.
   */
  readonly hashers: ((w: World, h: number) => number)[];
}

export function createSim(options: SimOptions): Sim {
  return {
    world: createWorld(options.seed),
    queue: createCommandQueue(),
    mapX: options.mapX,
    mapZ: options.mapZ,
    systems: [],
    onAccepted: null,
    profiler: null,
    hashers: [],
  };
}

/**
 * Registers `run` in `phase`. Call during setup, before the first step: the order is a
 * function of (phase, registration order) only, so every device builds the same list.
 */
export function registerSystem(sim: Sim, name: string, phase: PhaseId, run: System): void {
  const entry: RegisteredSystem = { name, phase, run };
  let at = sim.systems.length;
  while (at > 0 && (sim.systems[at - 1] as RegisteredSystem).phase > phase) at--;
  sim.systems.splice(at, 0, entry);
  if (sim.profiler) refreshProfilerSlots(sim, sim.profiler);
}

/** Queues a command (see {@link submitCommand}). */
export function submit(sim: Sim, cmd: Command): RejectReason {
  const r = submitCommand(sim.queue, sim.world, cmd);
  if (r === 0 && sim.onAccepted) sim.onAccepted(cmd);
  return r;
}

const COMMANDS_SLOT = 'commands';
const COMPACT_SLOT = 'compact';

function refreshProfilerSlots(sim: Sim, p: Profiler): void {
  const n = sim.systems.length + 2;
  p.names.length = 0;
  p.names.push(COMMANDS_SLOT);
  for (const s of sim.systems) p.names.push(s.name);
  p.names.push(COMPACT_SLOT);
  while (p.last.length < n) {
    p.last.push(0);
    p.mean.push(0);
    p.max.push(0);
  }
  p.last.length = p.mean.length = p.max.length = n;
}

/** Starts timing every system and the whole tick with `now` (milliseconds). */
export function enableProfiler(sim: Sim, now: () => number): Profiler {
  const p: Profiler = {
    now,
    names: [],
    last: [],
    mean: [],
    max: [],
    tickLast: 0,
    tickMean: 0,
    tickMax: 0,
  };
  sim.profiler = p;
  refreshProfilerSlots(sim, p);
  return p;
}

export function resetProfilerMax(p: Profiler): void {
  for (let i = 0; i < p.max.length; i++) p.max[i] = 0;
  p.tickMax = 0;
}

function note(p: Profiler, slot: number, ms: number): void {
  p.last[slot] = ms;
  p.mean[slot] = (p.mean[slot] as number) * 0.9 + ms * 0.1;
  if (ms > (p.max[slot] as number)) p.max[slot] = ms;
}

function stepProfiled(sim: Sim, p: Profiler): void {
  const w = sim.world;
  const systems = sim.systems;
  const t0 = p.now();
  let t = t0;
  applyCommands(sim.queue, w, sim.mapX, sim.mapZ);
  let t1 = p.now();
  note(p, 0, t1 - t);
  t = t1;
  for (let i = 0; i < systems.length; i++) {
    (systems[i] as RegisteredSystem).run(w, w.tick);
    t1 = p.now();
    note(p, i + 1, t1 - t);
    t = t1;
  }
  compactSoldiers(w);
  t1 = p.now();
  note(p, systems.length + 1, t1 - t);
  w.tick++;
  const total = t1 - t0;
  p.tickLast = total;
  p.tickMean = p.tickMean * 0.9 + total * 0.1;
  if (total > p.tickMax) p.tickMax = total;
}

/** Advances the world by one tick. No allocation. */
export function stepSim(sim: Sim): void {
  if (sim.profiler) {
    stepProfiled(sim, sim.profiler);
    return;
  }
  const w = sim.world;
  applyCommands(sim.queue, w, sim.mapX, sim.mapZ);
  const systems = sim.systems;
  for (let i = 0; i < systems.length; i++) (systems[i] as RegisteredSystem).run(w, w.tick);
  compactSoldiers(w);
  w.tick++;
}

/** State hash of the sim, for replay checks. */
export function simHash(sim: Sim): number {
  let h = hashWorld(sim.world);
  for (let i = 0; i < sim.hashers.length; i++)
    h = (sim.hashers[i] as (w: World, h: number) => number)(sim.world, h);
  return h >>> 0;
}
