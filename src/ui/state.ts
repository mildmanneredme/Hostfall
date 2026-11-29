import { signal } from '@preact/signals';
import type { MatchSummary } from './matchStats';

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
  /** -1 undecided, 0 or 1 the winner, 2 a draw. */
  winner: -1,
});

/**
 * Sandbox scenario economy readout, one entry per player (index = player id): Flux in whole
 * units, Command Points used and the cap. Empty arrays in other scenarios.
 */
export const economyState = signal<{
  readonly flux: readonly number[];
  readonly cpUsed: readonly number[];
  readonly cpCap: readonly number[];
}>({ flux: [], cpUsed: [], cpCap: [] });

/**
 * The result screen's statistics, captured once on the first snapshot that carries a winner (the
 * sim keeps running after the match is decided, so live values would keep moving). Null while the
 * match is undecided.
 */
export const matchFinal = signal<MatchSummary | null>(null);

/** Flat (squad id, `AbilityBit` flags) pairs from the sandbox snapshot; empty elsewhere. */
export const squadAbilities = signal<readonly number[]>([]);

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

/** Sticky mode buttons of the touch HUD (M4-T5). Written by app/ from the intent mapper. */
export interface HudModes {
  readonly select: boolean;
  readonly multi: boolean;
  readonly paint: boolean;
  readonly queue: boolean;
  readonly attackMove: boolean;
}

export const hudModes = signal<HudModes>({
  select: false,
  multi: false,
  paint: false,
  queue: false,
  attackMove: false,
});

/** How many squads are selected, so the deselect, attack and hold buttons can say when they apply. */
export const hudSelection = signal(0);

/** Input options shown in the HUD's settings panel. */
export const hudSettings = signal({ edgeScroll: false, haptics: false });

/** What the HUD buttons do; app/ fills these in. */
export const hudActions: {
  toggleMode(name: keyof HudModes): void;
  deselect(): void;
  hold(): void;
  zoom(direction: 1 | -1): void;
  setSetting(name: 'edgeScroll' | 'haptics', on: boolean): void;
} = {
  toggleMode: () => undefined,
  deselect: () => undefined,
  hold: () => undefined,
  zoom: () => undefined,
  setSetting: () => undefined,
};

/** True while the main menu is up (the page was opened with no parameters). */
export const menuOpen = signal(false);

/** Saved matches the main menu offers to play back, newest first; written by app/. */
export const savedReplays = signal<readonly { readonly id: string; readonly label: string }[]>([]);

/** The autosaved match the main menu offers to resume, if any; written by app/. */
export const savedMatch = signal<{ readonly label: string } | null>(null);

/**
 * Set while a saved match is re-run on the way back in: how far it has got (0 to 1), or `failed`
 * when the sim has changed since the save and the match can no longer be rebuilt. Null otherwise.
 */
export const resumeState = signal<{ readonly fraction: number; readonly failed: boolean } | null>(
  null,
);
/** Drops an unusable saved match and goes back to the menu; set by app/. */
export const resumeActions = { discard: (): void => undefined };

/**
 * Replay playback: 'off' in a live match, 'playing' while a saved match runs, 'drifted' once its
 * state stops matching the recording (made by another version of the game).
 */
export const replayState = signal<'off' | 'playing' | 'drifted'>('off');

/**
 * Accessibility options the Settings rows show (ids as strings, as the choice rows use them):
 * the team palette, the HUD scale in percent (80 to 140) and the motion choice. Written by app/.
 */
export const accessibilitySettings = signal<{
  readonly palette: string;
  readonly uiScale: string;
  readonly motion: string;
}>({ palette: 'default', uiScale: '100', motion: 'auto' });

export const accessibilityActions: {
  setPalette(id: string): void;
  setUiScale(id: string): void;
  setMotion(id: string): void;
} = {
  setPalette: () => undefined,
  setUiScale: () => undefined,
  setMotion: () => undefined,
};

/** Graphics options the Settings rows show: 'auto' lets the quality governor pick. Written by app/. */
export const graphicsSettings = signal<{ readonly quality: string; readonly fps60: boolean }>({
  quality: 'auto',
  fps60: true,
});

/** What the graphics rows do; app/ fills this in. */
export const graphicsActions: {
  setQuality(quality: string): void;
  setFps60(on: boolean): void;
} = {
  setQuality: () => undefined,
  setFps60: () => undefined,
};

/** A new version of the game is installed and waiting for the player to accept it. */
export const updateReady = signal(false);

/** True where the browser can go fullscreen (not iPhone Safari); written by app/. */
export const fullscreenAvailable = signal(false);

/** What the Fullscreen button does; app/ fills this in. */
export const fullscreenActions: { toggle(): void } = { toggle: () => undefined };
