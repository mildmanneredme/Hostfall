import type { PointerKind } from './types';

/** Gesture thresholds (docs/05 section 3). Touch needs more slack than a mouse. */
export const DRAG_PX: Readonly<Record<PointerKind, number>> = { mouse: 4, touch: 8 };
/** Hold this long without moving for a long-press. */
export const LONG_PRESS_MS = 350;
/** Two taps this close in time and space are a double tap. */
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_PX: Readonly<Record<PointerKind, number>> = { mouse: 6, touch: 24 };
/** Wheel zoom: factor = exp(-deltaY * k). Trackpad pinch (ctrl + wheel) sends small deltas. */
export const WHEEL_ZOOM_PER_PX = 0.0015;
export const PINCH_WHEEL_ZOOM_PER_PX = 0.01;
/** A lasso or paint path keeps a point only when it moved this far from the last one. */
export const PATH_POINT_PX = 6;
export const MAX_PATH_POINTS = 512;
