import { createRecogniser, type Recogniser } from './gestures';
import type { Gesture, PointerKind, PointerSample } from './types';

/**
 * DOM device adapter: Pointer Events and wheel only (docs/05 section 1). Converts events to
 * plain samples relative to the element and feeds the recogniser. Nothing here decides what a
 * gesture means.
 */

export interface DomAdapter {
  readonly recogniser: Recogniser;
  dispose(): void;
}

const kindOf = (e: PointerEvent): PointerKind => (e.pointerType === 'mouse' ? 'mouse' : 'touch');

export function attachPointerInput(
  el: HTMLElement,
  onGesture: (g: Gesture) => void,
  onKind?: (kind: PointerKind) => void,
): DomAdapter {
  el.style.touchAction = 'none';
  el.style.userSelect = 'none';
  el.style.setProperty('-webkit-touch-callout', 'none');

  const recogniser = createRecogniser(onGesture, (kind) => {
    el.dataset.inputMode = kind;
    onKind?.(kind);
  });
  el.dataset.inputMode = recogniser.lastKind;

  const sample = (e: PointerEvent): PointerSample => {
    const r = el.getBoundingClientRect();
    return {
      id: e.pointerId,
      kind: kindOf(e),
      x: e.clientX - r.left,
      y: e.clientY - r.top,
      t: e.timeStamp,
      button: e.pointerType === 'mouse' ? e.button : 0,
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
    };
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  let down = 0;
  const startTimer = (): void => {
    timer ??= setInterval(() => recogniser.advance(performance.now()), 50);
  };
  const stopTimer = (): void => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  const onDown = (e: PointerEvent): void => {
    el.setPointerCapture(e.pointerId);
    down++;
    startTimer();
    recogniser.down(sample(e));
    e.preventDefault();
  };
  const onMove = (e: PointerEvent): void => {
    recogniser.move(sample(e));
  };
  const release = (): void => {
    down = Math.max(0, down - 1);
    if (down === 0) stopTimer();
  };
  const onUp = (e: PointerEvent): void => {
    recogniser.up(sample(e));
    release();
  };
  const onCancel = (e: PointerEvent): void => {
    recogniser.cancel(e.pointerId);
    release();
  };
  const onWheel = (e: WheelEvent): void => {
    const r = el.getBoundingClientRect();
    // deltaMode 1 is lines: roughly 16 px a line.
    const deltaY = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    recogniser.wheel({ x: e.clientX - r.left, y: e.clientY - r.top, deltaY, ctrl: e.ctrlKey });
    e.preventDefault();
  };
  const noMenu = (e: Event): void => e.preventDefault();

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onCancel);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('contextmenu', noMenu);

  return {
    recogniser,
    dispose() {
      stopTimer();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', noMenu);
    },
  };
}
