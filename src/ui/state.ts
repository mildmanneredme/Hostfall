import { signal } from '@preact/signals';

/** UI-facing state written by app/ and read by components. */
export const fps = signal(0);
/** Average milliseconds per frame over the last half second. */
export const frameMs = signal(0);

/** Render-spike counters shown in the debug overlay (full overlay arrives in M1-T5). */
/** Worker sim readout for the debug overlay. */
export const simStats = signal({
  tick: 0,
  tickMsMean: 0,
  tickMsMax: 0,
  writeMs: 0,
  paused: false,
  speed: 1,
  systems: '',
});

export const debugStats = signal({
  soldiers: 0,
  snapshotWrites: 0,
  writesPerSecond: 0,
  drawCalls: 0,
  triangles: 0,
  drawn: 0,
  lod: 2,
});

/** One squad offered by the overlap chooser (M4-T3). Screen position in CSS px. */
export interface ChooserSquad {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly unitType: number;
}

/** The open overlap chooser, or null. Written by app/, read by the chooser component. */
export const overlapChooser = signal<readonly ChooserSquad[] | null>(null);

/** What the chooser's buttons do; app/ fills these in. */
export const chooserActions: { choose(id: number): void; dismiss(): void } = {
  choose: () => undefined,
  dismiss: () => undefined,
};
