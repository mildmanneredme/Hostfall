import { signal } from '@preact/signals';

/** One selected squad as the info panel shows it. Written by app/, read by the panel. */
export interface SquadInfo {
  readonly id: number;
  /** Display name, for example "Rifles 3". */
  readonly name: string;
  /** Live soldiers. */
  readonly count: number;
  /** Soldiers at full strength. */
  readonly maxCount: number;
  /** Mean soldier health, 0 to 1. */
  readonly health: number;
  /** Morale, 0 to 1, or null until the snapshot carries it (M5). */
  readonly morale: number | null;
}

/** The selected squads, or an empty array. The panel shows the first and summarises the rest. */
export const selectedSquadInfo = signal<readonly SquadInfo[]>([]);

/**
 * The minimap's canvas, set by the frame when it mounts. The owner of the camera wiring draws
 * into it and attaches its own pointer handling; the frame only reserves the slot.
 */
export const minimapCanvas = signal<HTMLCanvasElement | null>(null);
