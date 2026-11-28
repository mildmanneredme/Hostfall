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

export interface Sim {
  readonly world: World;
  readonly queue: CommandQueue;
  readonly mapX: number;
  readonly mapZ: number;
  /** Systems in execution order (phase, then registration). */
  readonly systems: RegisteredSystem[];
  /** Called with each accepted command at submission; the replay recorder hooks here. */
  onAccepted: ((cmd: Command) => void) | null;
}

export function createSim(options: SimOptions): Sim {
  return {
    world: createWorld(options.seed),
    queue: createCommandQueue(),
    mapX: options.mapX,
    mapZ: options.mapZ,
    systems: [],
    onAccepted: null,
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
}

/** Queues a command (see {@link submitCommand}). */
export function submit(sim: Sim, cmd: Command): RejectReason {
  const r = submitCommand(sim.queue, sim.world, cmd);
  if (r === 0 && sim.onAccepted) sim.onAccepted(cmd);
  return r;
}

/** Advances the world by one tick. No allocation. */
export function stepSim(sim: Sim): void {
  const w = sim.world;
  applyCommands(sim.queue, w, sim.mapX, sim.mapZ);
  const systems = sim.systems;
  for (let i = 0; i < systems.length; i++) (systems[i] as RegisteredSystem).run(w, w.tick);
  compactSoldiers(w);
  w.tick++;
}

/** State hash of the sim, for replay checks. */
export function simHash(sim: Sim): number {
  return hashWorld(sim.world);
}
