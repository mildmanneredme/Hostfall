/**
 * Input types (docs/05 section 1). Pointer positions are CSS pixels relative to the game
 * canvas. Everything below the device adapters works on these plain objects, so the whole
 * input stack is tested with synthetic event streams and no browser.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * What kind of pointer. `pen` is treated as `touch` (no hover, no right button), so only two
 * behaviours exist: the input mode is the last type seen, not "is this a phone".
 */
export type PointerKind = 'mouse' | 'touch';

export interface PointerSample {
  readonly id: number;
  readonly kind: PointerKind;
  readonly x: number;
  readonly y: number;
  /** Milliseconds, any monotonic clock. */
  readonly t: number;
  /** Which button went down or came up: 0 left, 1 middle, 2 right. Touch is always 0. */
  readonly button: number;
  readonly shift: boolean;
  readonly ctrl: boolean;
}

export interface WheelSample {
  readonly x: number;
  readonly y: number;
  /** Pixels scrolled (positive scrolls down, which zooms out). */
  readonly deltaY: number;
  /** Trackpad pinch arrives as a wheel event with ctrlKey set. */
  readonly ctrl: boolean;
}

/** Low-level gestures, before the app's context (selection, mode) decides what they mean. */
export type Gesture =
  | { readonly type: 'tap'; readonly p: Point; readonly sample: PointerSample }
  | { readonly type: 'doubleTap'; readonly p: Point; readonly sample: PointerSample }
  | { readonly type: 'longPress'; readonly p: Point; readonly sample: PointerSample }
  | {
      readonly type: 'dragStart';
      readonly from: Point;
      readonly p: Point;
      readonly sample: PointerSample;
      /** The drag began after a long-press (touch lasso). */
      readonly afterLongPress: boolean;
      /** Time of the move that crossed the drag threshold (not the original press). */
      readonly t: number;
    }
  | {
      readonly type: 'dragMove';
      readonly from: Point;
      readonly p: Point;
      readonly dx: number;
      readonly dy: number;
      /** The pointer sample's own time, so batched events keep their real spacing. */
      readonly t: number;
    }
  | { readonly type: 'dragEnd'; readonly from: Point; readonly p: Point; readonly t: number }
  | { readonly type: 'dragCancel' }
  | {
      readonly type: 'pinch';
      readonly focus: Point;
      readonly factor: number;
      readonly dx: number;
      readonly dy: number;
    }
  | { readonly type: 'pinchEnd' }
  | { readonly type: 'wheel'; readonly focus: Point; readonly factor: number };

export type Shape =
  | {
      readonly kind: 'rect';
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
    }
  | { readonly kind: 'lasso'; readonly points: readonly Point[] };

/** Device-independent intents (docs/05 section 1). */
export type Intent =
  | { readonly type: 'selectAt'; readonly point: Point; readonly additive: boolean }
  | { readonly type: 'selectArea'; readonly shape: Shape; readonly additive: boolean }
  | { readonly type: 'selectSimilar'; readonly point: Point }
  | { readonly type: 'contextCommand'; readonly point: Point; readonly queued: boolean }
  | { readonly type: 'attackMove'; readonly point: Point; readonly queued: boolean }
  | {
      readonly type: 'faceDrag';
      readonly from: Point;
      readonly to: Point;
      readonly queued: boolean;
    }
  | { readonly type: 'paintPath'; readonly points: readonly Point[]; readonly queued: boolean }
  /** Screen pixels the ground should follow the pointer by. `final` marks the end of a pan drag. */
  | {
      readonly type: 'cameraPan';
      readonly dx: number;
      readonly dy: number;
      readonly final?: boolean;
      /** The pointer's own event time in ms, for fling velocity. */
      readonly t?: number;
    }
  | { readonly type: 'cameraZoom'; readonly factor: number; readonly focus: Point }
  /** `point` is a world position (x, z in metres), as the minimap supplies it, not a screen point. */
  | { readonly type: 'cameraJump'; readonly point: Point }
  | { readonly type: 'ability'; readonly id: number; readonly target?: Point }
  | { readonly type: 'stance'; readonly id: number }
  | { readonly type: 'formation'; readonly id: number }
  | { readonly type: 'group'; readonly n: number; readonly op: 'assign' | 'recall' | 'jump' }
  /** Production (M7): queue a unit at a structure; `unitType` is the sim unit type id. */
  | { readonly type: 'train'; readonly structure: number; readonly unitType: number }
  /** Remove the newest queued unit at a structure (its Flux is refunded). */
  | { readonly type: 'cancelTrain'; readonly structure: number }
  /** Finished squads of a structure walk to this screen point. */
  | { readonly type: 'rally'; readonly structure: number; readonly point: Point }
  /** Halt (toggle) the selected Convoys. */
  | { readonly type: 'halt' }
  /** Two players on one device: act as this player from now on. */
  | { readonly type: 'seat'; readonly player: number };

export type IntentType = Intent['type'];

/** What is under a screen point; supplied by picking (M4-T3). */
export type HitKind = 'none' | 'squad' | 'selectedSquad' | 'enemy';
