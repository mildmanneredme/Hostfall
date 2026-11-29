import { signal } from '@preact/signals';

/** One thing a structure can train, as the production panel shows it. Written by app/. */
export interface ProductionOption {
  /** Sim unit type: what the Train command carries. */
  readonly unitType: number;
  /** Display name, for example "Fusiliers". */
  readonly name: string;
  /** Flux cost of one squad. */
  readonly cost: number;
  /** Command Points it uses. */
  readonly cp: number;
  /** False while it cannot be ordered now (cannot afford it, over the cap, not unlocked). */
  readonly available: boolean;
}

/** The selected structure of the local player, as the production panel shows it. */
export interface StructureInfo {
  /** Stable structure id, the handle commands use. */
  readonly id: number;
  /** Display name, for example "Muster Hall". */
  readonly name: string;
  /** Finished; false while under construction. */
  readonly complete: boolean;
  /** Construction progress, percent. */
  readonly build: number;
  /** Hit points, percent. */
  readonly hp: number;
  /** Connected to supply (finished structures that are not linked work at half rate). */
  readonly linked: boolean;
  /** Something is in its queue now. */
  readonly producing: boolean;
  /** Squads waiting in the queue, including the one in progress. */
  readonly queued: number;
  /** What it can train; empty for structures that train nothing. */
  readonly options: readonly ProductionOption[];
}

/** The selected structure, or null. The panel is hidden while this is null. */
export const selectedStructure = signal<StructureInfo | null>(null);

/**
 * What the panel's buttons do; app/ fills these in with intents. `rally` arms a rally point for
 * the structure: the next tap on the ground sets it.
 */
export const productionActions: {
  train(structure: number, unitType: number): void;
  cancel(structure: number): void;
  rally(structure: number): void;
  seat(player: number): void;
} = {
  train: () => undefined,
  cancel: () => undefined,
  rally: () => undefined,
  seat: () => undefined,
};

/** The player this device is commanding (the sandbox's seat switch changes it). */
export const localSeat = signal(0);
/** True when one device commands both seats, which shows the seat switch. */
export const twoSeats = signal(false);

/** One line for the structure's state, with a tone for its colour. */
export function structureStatus(s: StructureInfo): {
  readonly label: string;
  readonly tone: 'ok' | 'warn' | 'danger';
} {
  if (!s.complete) return { label: `Building ${Math.round(s.build)}%`, tone: 'warn' };
  if (s.hp < 35) return { label: 'Badly damaged', tone: 'danger' };
  if (!s.linked) return { label: 'No supply link', tone: 'warn' };
  if (s.producing) return { label: `Training ${s.queued}`, tone: 'ok' };
  return { label: 'Ready', tone: 'ok' };
}

/** Whether a Train button is live: the structure is finished and the option is available. */
export const canTrain = (s: StructureInfo, o: ProductionOption): boolean =>
  s.complete && o.available;

/** Flux as a short readout: 1,250 stays whole, 12,400 becomes 12.4k. */
export function formatFlux(flux: number): string {
  const n = Math.max(0, Math.floor(flux));
  if (n < 10_000) return n.toLocaleString('en-US');
  return `${(n / 1000).toFixed(1)}k`;
}
