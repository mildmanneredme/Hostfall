import type { QualityName } from '../render/quality';

/**
 * Runtime quality governor (performance doc section 4). Pure state machine: feed it the
 * average frame time of each measuring window and it says which rung of the quality ladder to
 * draw at. It steps down after the frame time stays over target for {@link DOWN_MS}, steps back
 * up after {@link UP_MS} of staying comfortably under, and never climbs past a rung that
 * already failed once (that would flap). Past the last rung it asks for the 30 fps cap.
 */
export interface Rung {
  readonly quality: QualityName;
  /** Multiplier on the preset's pixel-ratio cap (dynamic resolution, floor 0.6). */
  readonly scale: number;
}

/** Best to worst. The order follows the doc: resolution first, then the preset's own features. */
export const LADDER: readonly Rung[] = [
  { quality: 'high', scale: 1 },
  { quality: 'high', scale: 0.8 },
  { quality: 'medium', scale: 1 },
  { quality: 'medium', scale: 0.8 },
  { quality: 'low', scale: 1 },
  { quality: 'low', scale: 0.8 },
  { quality: 'low', scale: 0.6 },
];

export const DOWN_MS = 2_000;
export const UP_MS = 10_000;
/** Frame time over `target * OVER` counts as missing the target. */
export const OVER = 1.15;
/** Frame time under `target * UNDER` counts as headroom. */
export const UNDER = 1.05;

export interface GovernorChange {
  readonly rung: Rung;
  readonly capped30: boolean;
}

export interface Governor {
  /** Reports one window's average frame time; returns the new setting when it changed. */
  sample(frameMs: number, windowMs: number): GovernorChange | null;
  current(): GovernorChange;
  /** Locks the 30 fps cap on or off (the Settings toggle); the governor stops managing it. */
  setCap30(on: boolean): GovernorChange;
  /** Pins the ladder at `rung` (the Settings quality choice); the governor stops stepping. */
  pin(rung: number): GovernorChange;
  /** Back to automatic: steps resume from the current rung. */
  unpin(): GovernorChange;
}

export function rungIndexFor(quality: QualityName): number {
  const i = LADDER.findIndex((r) => r.quality === quality && r.scale === 1);
  return i < 0 ? 2 : i;
}

export function createGovernor(options: {
  /** Rung to start at. */
  start: number;
  /** Start with the 30 fps cap on (phones). */
  cap30?: boolean;
}): Governor {
  let index = Math.max(0, Math.min(LADDER.length - 1, options.start));
  let capped30 = options.cap30 ?? false;
  let capLocked = false;
  let pinned = false;
  let over = 0;
  let under = 0;
  /** Best rung allowed: raised each time a step up fails, so it cannot flap. */
  let ceiling = 0;
  let lastUpAt = -Infinity;
  let clock = 0;

  const change = (): GovernorChange => ({ rung: LADDER[index] as Rung, capped30 });

  return {
    sample(frameMs, windowMs) {
      if (pinned) return null;
      clock += windowMs;
      const targetMs = capped30 ? 1000 / 30 : 1000 / 60;
      if (frameMs > targetMs * OVER) {
        under = 0;
        over += windowMs;
        if (over < DOWN_MS) return null;
        over = 0;
        if (index < LADDER.length - 1) {
          // Dropping soon after a step up means that rung is too heavy: stop going back to it.
          if (clock - lastUpAt < 3 * UP_MS) ceiling = Math.max(ceiling, index + 1);
          index++;
          return change();
        }
        if (!capped30 && !capLocked) {
          capped30 = true;
          return change();
        }
        return null;
      }
      over = 0;
      if (frameMs < targetMs * UNDER && index > ceiling) {
        under += windowMs;
        if (under < UP_MS) return null;
        under = 0;
        lastUpAt = clock;
        index--;
        return change();
      }
      under = 0;
      return null;
    },
    current: change,
    pin(rung) {
      pinned = true;
      index = Math.max(0, Math.min(LADDER.length - 1, rung));
      over = 0;
      under = 0;
      return change();
    },
    unpin() {
      pinned = false;
      ceiling = 0;
      over = 0;
      under = 0;
      return change();
    },
    setCap30(on) {
      capped30 = on;
      capLocked = true;
      over = 0;
      under = 0;
      return change();
    },
  };
}

/** The rung a device starts on: remembered choice first, else a guess from its hardware. */
export function startRung(hints: {
  stored: QualityName | null;
  coarsePointer: boolean;
  cores: number;
  memoryGb: number;
}): number {
  if (hints.stored) return rungIndexFor(hints.stored);
  if (hints.coarsePointer || hints.cores <= 4 || hints.memoryGb <= 4) return rungIndexFor('low');
  if (hints.cores >= 8 && hints.memoryGb >= 8) return rungIndexFor('high');
  return rungIndexFor('medium');
}
