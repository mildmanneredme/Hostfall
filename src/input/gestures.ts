import {
  DOUBLE_TAP_MS,
  DOUBLE_TAP_PX,
  DRAG_PX,
  LONG_PRESS_MS,
  PINCH_WHEEL_ZOOM_PER_PX,
  WHEEL_ZOOM_PER_PX,
} from './thresholds';
import type { Gesture, Point, PointerKind, PointerSample, WheelSample } from './types';

/**
 * Gesture recogniser: turns pointer samples into tap, double tap, long press, drag, pinch and
 * wheel gestures. Pure state machine; the caller supplies timestamps and calls `advance(now)`
 * (from a timer) so a long-press can fire while the pointer is still.
 */

interface Track {
  readonly sample: PointerSample;
  x: number;
  y: number;
  dragging: boolean;
  longPressed: boolean;
  /** Part of a multi-touch gesture or otherwise spent: produces no tap when released. */
  consumed: boolean;
}

export interface Recogniser {
  down(s: PointerSample): void;
  move(s: PointerSample): void;
  up(s: PointerSample): void;
  cancel(id: number): void;
  wheel(w: WheelSample): void;
  /** Lets time-based gestures (long press) fire. */
  advance(now: number): void;
  /** The kind of the most recent pointer: the input mode. */
  readonly lastKind: PointerKind;
}

export function createRecogniser(
  emit: (g: Gesture) => void,
  onKind?: (kind: PointerKind) => void,
): Recogniser {
  const tracks = new Map<number, Track>();
  let lastKind: PointerKind = 'mouse';
  let lastTap: { x: number; y: number; t: number; button: number } | undefined;
  let pinching = false;
  let pinchDist = 0;
  let pinchCx = 0;
  let pinchCy = 0;

  const pt = (x: number, y: number): Point => ({ x, y });

  function seeKind(kind: PointerKind): void {
    if (kind !== lastKind) {
      lastKind = kind;
      onKind?.(kind);
    }
  }

  function twoTracks(): [Track, Track] | undefined {
    if (tracks.size !== 2) return undefined;
    const it = tracks.values();
    return [it.next().value as Track, it.next().value as Track];
  }

  function startPinch(): void {
    const two = twoTracks();
    if (!two) return;
    for (const t of two) {
      if (t.dragging) emit({ type: 'dragCancel' });
      t.dragging = false;
      t.consumed = true;
    }
    pinching = true;
    pinchDist = Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y);
    pinchCx = (two[0].x + two[1].x) / 2;
    pinchCy = (two[0].y + two[1].y) / 2;
  }

  function movePinch(): void {
    const two = twoTracks();
    if (!two || !pinching) return;
    const dist = Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y);
    const cx = (two[0].x + two[1].x) / 2;
    const cz = (two[0].y + two[1].y) / 2;
    const factor = pinchDist > 0 && dist > 0 ? dist / pinchDist : 1;
    emit({ type: 'pinch', focus: pt(cx, cz), factor, dx: cx - pinchCx, dy: cz - pinchCy });
    pinchDist = dist;
    pinchCx = cx;
    pinchCy = cz;
  }

  return {
    get lastKind() {
      return lastKind;
    },

    down(s) {
      seeKind(s.kind);
      tracks.set(s.id, {
        sample: s,
        x: s.x,
        y: s.y,
        dragging: false,
        longPressed: false,
        consumed: false,
      });
      if (tracks.size === 2 && s.kind === 'touch') startPinch();
      else if (tracks.size > 2) tracks.get(s.id)!.consumed = true;
    },

    move(s) {
      const t = tracks.get(s.id);
      if (!t) return;
      const px = t.x;
      const py = t.y;
      t.x = s.x;
      t.y = s.y;
      if (pinching) {
        movePinch();
        return;
      }
      if (t.consumed) return;
      const from = t.sample;
      if (!t.dragging) {
        const limit = DRAG_PX[from.kind];
        if (Math.hypot(s.x - from.x, s.y - from.y) < limit) return;
        t.dragging = true;
        emit({
          type: 'dragStart',
          from: pt(from.x, from.y),
          p: pt(s.x, s.y),
          sample: from,
          afterLongPress: t.longPressed,
          t: s.t,
        });
        return;
      }
      emit({
        type: 'dragMove',
        from: pt(from.x, from.y),
        p: pt(s.x, s.y),
        dx: s.x - px,
        dy: s.y - py,
        t: s.t,
      });
    },

    up(s) {
      const t = tracks.get(s.id);
      if (!t) return;
      tracks.delete(s.id);
      if (pinching) {
        if (tracks.size < 2) {
          pinching = false;
          emit({ type: 'pinchEnd' });
        }
        return;
      }
      if (t.consumed) return;
      const from = t.sample;
      if (t.dragging) {
        emit({ type: 'dragEnd', from: pt(from.x, from.y), p: pt(s.x, s.y), t: s.t });
        return;
      }
      if (t.longPressed) return; // a long press that never moved is spent
      const p = pt(s.x, s.y);
      const prev = lastTap;
      if (
        prev &&
        prev.button === from.button &&
        s.t - prev.t <= DOUBLE_TAP_MS &&
        Math.hypot(s.x - prev.x, s.y - prev.y) <= DOUBLE_TAP_PX[from.kind]
      ) {
        lastTap = undefined;
        emit({ type: 'doubleTap', p, sample: from });
        return;
      }
      lastTap = { x: s.x, y: s.y, t: s.t, button: from.button };
      emit({ type: 'tap', p, sample: from });
    },

    cancel(id) {
      const t = tracks.get(id);
      if (!t) return;
      tracks.delete(id);
      if (t.dragging) emit({ type: 'dragCancel' });
      if (pinching && tracks.size < 2) {
        pinching = false;
        emit({ type: 'pinchEnd' });
      }
    },

    wheel(w) {
      const k = w.ctrl ? PINCH_WHEEL_ZOOM_PER_PX : WHEEL_ZOOM_PER_PX;
      emit({ type: 'wheel', focus: pt(w.x, w.y), factor: Math.exp(-w.deltaY * k) });
    },

    advance(now) {
      if (tracks.size !== 1 || pinching) return;
      const t = tracks.values().next().value as Track;
      // A held mouse button is just a slow click; only touch has a long press.
      if (t.sample.kind !== 'touch' || t.dragging || t.consumed || t.longPressed) return;
      if (now - t.sample.t < LONG_PRESS_MS) return;
      t.longPressed = true;
      emit({ type: 'longPress', p: pt(t.sample.x, t.sample.y), sample: t.sample });
    },
  };
}
