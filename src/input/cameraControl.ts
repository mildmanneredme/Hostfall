import type { Intent, PointerKind } from './types';

/**
 * Camera control from intents (docs/05 section 5): drag pan with inertia on touch, wheel and
 * pinch zoom about a focus, named zoom stops, held-key pan and optional edge scroll.
 *
 * It drives any camera with the structural interface below (the render camera satisfies it), so
 * `input` stays free of render imports and the controller is tested with a fake camera.
 */

export interface CameraLike {
  readonly width: number;
  readonly groundDepth: number;
  panTo(x: number, z: number): void;
  panBy(dx: number, dz: number): void;
  panByScreen(ndcDx: number, ndcDy: number): void;
  /** Multiplies the zoom by `factor` (above 1 zooms out) about a normalised screen position. */
  zoomAt(factor: number, ndcX: number, ndcY: number): void;
  stepZoom(direction: 1 | -1): unknown;
}

/** Keyboard pan speed in view widths per second. */
export const KEY_PAN_VIEWS_PER_SECOND = 0.6;
/** Edge scroll: the band at each screen edge, in CSS px, and its speed in view widths per second. */
export const EDGE_BAND_PX = 16;
export const EDGE_PAN_VIEWS_PER_SECOND = 0.7;
/** Touch inertia: the fling decays with this time constant and stops below the minimum speed. */
export const INERTIA_TAU_MS = 325;
export const INERTIA_MIN_PX_PER_MS = 0.02;
/** A fling needs the finger to have been moving this recently when it lifted. */
export const FLING_WINDOW_MS = 100;
const RING = 16;

export interface CameraControl {
  /** Feed every camera intent here; other intents are ignored. */
  handle(intent: Intent): void;
  /** Call once a frame with the clock in milliseconds. */
  update(now: number): void;
  setViewport(width: number, height: number): void;
  /** The last pointer kind: inertia and edge scroll depend on it. */
  setInputKind(kind: PointerKind): void;
  /** Held-key pan direction, each axis -1, 0 or 1 (+x right, +z down the screen). */
  setKeyPan(x: number, z: number): void;
  /** Pointer position in canvas px for edge scroll, or null when it left the window. */
  setPointer(x: number, y: number): void;
  clearPointer(): void;
  setEdgeScroll(enabled: boolean): void;
  stepZoom(direction: 1 | -1): void;
  /** True while a fling is still moving, so tests can wait for it to settle. */
  readonly coasting: boolean;
}

export function createCameraControl(camera: CameraLike): CameraControl {
  let w = 1;
  let h = 1;
  let kind: PointerKind = 'mouse';
  let keyX = 0;
  let keyZ = 0;
  let edge = false;
  let px = -1;
  let py = -1;
  let hasPointer = false;
  let last = 0;
  // Recent pan events (time in ms, pixels) for the fling velocity, in a small ring. Event time
  // is the pointer event's own time, so a slow frame rate does not blur it.
  const ringT = new Float64Array(RING);
  const ringX = new Float64Array(RING);
  const ringY = new Float64Array(RING);
  let ringN = 0;
  let ringHead = 0;
  let flingVx = 0;
  let flingVy = 0;

  const panPx = (dx: number, dy: number): void => {
    camera.panByScreen((2 * dx) / w, (-2 * dy) / h);
  };

  /** Starts a fling from the pan events of the last FLING_WINDOW_MS, if the finger was moving. */
  function fling(nowT: number): void {
    let n = 0;
    let t0 = Infinity;
    let t1 = -Infinity;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < ringN; i++) {
      const idx = (ringHead - 1 - i + RING * 2) % RING;
      const t = ringT[idx] ?? 0;
      if (nowT - t > FLING_WINDOW_MS) break;
      n++;
      if (t < t0) t0 = t;
      if (t > t1) t1 = t;
      sx += ringX[idx] ?? 0;
      sy += ringY[idx] ?? 0;
    }
    if (n < 2 || t1 - t0 < 4) return;
    // The earliest event's pixels happened before the window opened, so leave them out.
    const first = (ringHead - n + RING * 2) % RING;
    const dtSpan = t1 - t0;
    flingVx = (sx - (ringX[first] ?? 0)) / dtSpan;
    flingVy = (sy - (ringY[first] ?? 0)) / dtSpan;
  }

  function handle(intent: Intent): void {
    switch (intent.type) {
      case 'cameraPan': {
        if (intent.final) {
          // The finger lifted. A fling needs it to have been moving a moment ago.
          if (kind === 'touch' && intent.t !== undefined) fling(intent.t);
          ringN = 0;
          return;
        }
        flingVx = 0;
        flingVy = 0;
        if (intent.dx === 0 && intent.dy === 0) return;
        if (intent.t === undefined) {
          // A pan without an event time (the pinch centre moving) is never a fling.
          ringN = 0;
          panPx(intent.dx, intent.dy);
          return;
        }
        ringT[ringHead] = intent.t;
        ringX[ringHead] = intent.dx;
        ringY[ringHead] = intent.dy;
        ringHead = (ringHead + 1) % RING;
        if (ringN < RING) ringN++;
        panPx(intent.dx, intent.dy);
        return;
      }
      case 'cameraZoom': {
        flingVx = 0;
        flingVy = 0;
        camera.zoomAt(
          1 / intent.factor,
          (2 * intent.focus.x) / w - 1,
          1 - (2 * intent.focus.y) / h,
        );
        return;
      }
      case 'cameraJump':
        flingVx = 0;
        flingVy = 0;
        camera.panTo(intent.point.x, intent.point.y);
        return;
      default:
        return;
    }
  }

  function update(now: number): void {
    // Intents arrive between frames; they are stamped with the time of the last update.
    const dt = last === 0 ? 0 : Math.min(100, now - last);
    last = now;
    if (dt <= 0) return;

    if (flingVx !== 0 || flingVy !== 0) {
      panPx(flingVx * dt, flingVy * dt);
      const decay = Math.exp(-dt / INERTIA_TAU_MS);
      flingVx *= decay;
      flingVy *= decay;
      if (Math.hypot(flingVx, flingVy) < INERTIA_MIN_PX_PER_MS) {
        flingVx = 0;
        flingVy = 0;
      }
    }

    let dirX = keyX;
    let dirZ = keyZ;
    if (edge && kind === 'mouse' && hasPointer) {
      if (px < EDGE_BAND_PX) dirX -= 1;
      else if (px > w - EDGE_BAND_PX) dirX += 1;
      if (py < EDGE_BAND_PX) dirZ -= 1;
      else if (py > h - EDGE_BAND_PX) dirZ += 1;
    }
    if (dirX !== 0 || dirZ !== 0) {
      dirX = Math.max(-1, Math.min(1, dirX));
      dirZ = Math.max(-1, Math.min(1, dirZ));
      const len = Math.hypot(dirX, dirZ);
      const speed =
        (keyX !== 0 || keyZ !== 0 ? KEY_PAN_VIEWS_PER_SECOND : EDGE_PAN_VIEWS_PER_SECOND) *
        camera.width;
      const step = (speed * dt) / 1000 / len;
      // Ground z is not screen y: moving a view width in z covers the same metres on screen.
      camera.panBy(dirX * step, dirZ * step);
    }
  }

  return {
    handle,
    update,
    setViewport(width, height) {
      w = Math.max(1, width);
      h = Math.max(1, height);
    },
    setInputKind(k) {
      kind = k;
    },
    setKeyPan(x, z) {
      keyX = x;
      keyZ = z;
    },
    setPointer(x, y) {
      px = x;
      py = y;
      hasPointer = true;
    },
    clearPointer() {
      hasPointer = false;
    },
    setEdgeScroll(enabled) {
      edge = enabled;
    },
    stepZoom(direction) {
      flingVx = 0;
      flingVy = 0;
      camera.stepZoom(direction);
    },
    get coasting() {
      return flingVx !== 0 || flingVy !== 0;
    },
  };
}
