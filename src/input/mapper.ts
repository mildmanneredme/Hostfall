import { MAX_PATH_POINTS, PATH_POINT_PX } from './thresholds';
import type { Gesture, HitKind, Intent, Point, PointerKind, PointerSample, Shape } from './types';

/**
 * Intent mapper: decides what a gesture means given the app's context (what is under the
 * pointer, whether anything is selected) and the sticky mode buttons. No DOM, no device code.
 *
 * Desktop (docs/05 section 2): left click selects, left drag boxes, right click is the smart
 * order, right drag is face and frontage, middle drag pans.
 * Touch (section 3): tap selects or orders, a drag on empty ground pans, a drag that starts on
 * a selected squad is face and frontage, and Select, Paint and the long-press give a lasso.
 */

export interface MapperContext {
  /** What is under a screen point (picking, M4-T3). */
  hit(p: Point): HitKind;
  hasSelection(): boolean;
}

/** Mode buttons. `select`, `paint` and `attackMove` clear themselves after one use. */
export interface Modes {
  select: boolean;
  multi: boolean;
  paint: boolean;
  queue: boolean;
  attackMove: boolean;
}

export type ModeName = keyof Modes;

export type DragPurpose = 'rect' | 'lasso' | 'face' | 'paint' | 'pan';

/** What the overlay draws while a drag is in progress. */
export interface DragPreview {
  readonly purpose: DragPurpose;
  readonly from: Point;
  readonly to: Point;
  readonly points: readonly Point[];
}

export interface Mapper {
  gesture(g: Gesture): void;
  readonly modes: Readonly<Modes>;
  setMode(name: ModeName, on: boolean): void;
  toggleMode(name: ModeName): void;
  /** The A hotkey: the next click is an attack-move. */
  armAttackMove(): void;
  /** Null when no drag that draws something is in progress. */
  preview(): DragPreview | null;
}

interface Drag {
  readonly purpose: DragPurpose;
  readonly shift: boolean;
  readonly from: Point;
  to: Point;
  readonly points: Point[];
}

const dist2 = (a: Point, b: Point): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export function createMapper(
  ctx: MapperContext,
  emit: (intent: Intent) => void,
  onModes?: (modes: Readonly<Modes>) => void,
): Mapper {
  const modes: Modes = {
    select: false,
    multi: false,
    paint: false,
    queue: false,
    attackMove: false,
  };
  let drag: Drag | undefined;

  function setMode(name: ModeName, on: boolean): void {
    if (modes[name] === on) return;
    modes[name] = on;
    // Select, Paint and attack-move are mutually exclusive "what the next gesture does" modes.
    if (on && (name === 'select' || name === 'paint' || name === 'attackMove')) {
      for (const other of ['select', 'paint', 'attackMove'] as const)
        if (other !== name) modes[other] = false;
    }
    onModes?.(modes);
  }

  function endOneShot(name: 'select' | 'paint' | 'attackMove'): void {
    if (modes[name]) setMode(name, false);
  }

  function purposeFor(
    kind: PointerKind,
    s: PointerSample,
    from: Point,
    afterLongPress: boolean,
  ): DragPurpose {
    if (modes.paint) return 'paint';
    if (kind === 'mouse') {
      if (s.button === 1) return 'pan';
      if (s.button === 2) return ctx.hasSelection() ? 'face' : 'pan';
      return 'rect';
    }
    if (modes.select || afterLongPress) return 'lasso';
    if (ctx.hit(from) === 'selectedSquad') return 'face';
    return 'pan';
  }

  function extend(d: Drag, p: Point): void {
    d.to = p;
    if (d.purpose !== 'lasso' && d.purpose !== 'paint') return;
    const last = d.points[d.points.length - 1];
    if (last === undefined || dist2(last, p) >= PATH_POINT_PX * PATH_POINT_PX) {
      if (d.points.length < MAX_PATH_POINTS) d.points.push(p);
    }
  }

  function finish(d: Drag, t: number): void {
    const queued = d.shift || modes.queue;
    switch (d.purpose) {
      case 'rect': {
        const shape: Shape = { kind: 'rect', x0: d.from.x, y0: d.from.y, x1: d.to.x, y1: d.to.y };
        emit({ type: 'selectArea', shape, additive: d.shift });
        break;
      }
      case 'lasso': {
        const points = [...d.points];
        if (points[points.length - 1] !== d.to) points.push(d.to);
        emit({
          type: 'selectArea',
          shape: { kind: 'lasso', points },
          additive: d.shift || modes.multi,
        });
        endOneShot('select');
        break;
      }
      case 'face':
        emit({ type: 'faceDrag', from: d.from, to: d.to, queued });
        break;
      case 'paint': {
        const points = [...d.points];
        if (points[points.length - 1] !== d.to) points.push(d.to);
        emit({ type: 'paintPath', points, queued });
        endOneShot('paint');
        break;
      }
      case 'pan':
        emit({ type: 'cameraPan', dx: 0, dy: 0, final: true, t });
        break;
    }
  }

  function tap(p: Point, s: PointerSample): void {
    if (s.kind === 'mouse') {
      if (s.button === 2) {
        if (ctx.hasSelection())
          emit({ type: 'contextCommand', point: p, queued: s.shift || modes.queue });
        return;
      }
      if (s.button !== 0) return;
      if (modes.attackMove && ctx.hasSelection()) {
        emit({ type: 'attackMove', point: p, queued: s.shift || modes.queue });
        endOneShot('attackMove');
        return;
      }
      if (s.ctrl) {
        emit({ type: 'selectSimilar', point: p });
        return;
      }
      emit({ type: 'selectAt', point: p, additive: s.shift });
      return;
    }
    // Touch.
    if (modes.paint || modes.select) return;
    if (modes.attackMove && ctx.hasSelection()) {
      emit({ type: 'attackMove', point: p, queued: modes.queue });
      endOneShot('attackMove');
      return;
    }
    const hit = ctx.hit(p);
    if (hit === 'squad' || hit === 'selectedSquad') {
      emit({ type: 'selectAt', point: p, additive: modes.multi });
    } else if (ctx.hasSelection()) {
      emit({ type: 'contextCommand', point: p, queued: modes.queue });
    } else {
      // Nothing to order: an empty tap deselects (a no-op when nothing is selected).
      emit({ type: 'selectAt', point: p, additive: false });
    }
  }

  function gesture(g: Gesture): void {
    switch (g.type) {
      case 'tap':
        tap(g.p, g.sample);
        break;
      case 'doubleTap': {
        const hit = ctx.hit(g.p);
        if (g.sample.kind === 'mouse') {
          // The first click of a left double click already selected; the second selects the type.
          // Other buttons (two quick right-click orders) are ordinary clicks.
          if (g.sample.button === 0) emit({ type: 'selectSimilar', point: g.p });
          else tap(g.p, g.sample);
        } else if (hit === 'squad' || hit === 'selectedSquad') {
          emit({ type: 'selectSimilar', point: g.p });
        } else {
          // A quick second tap on the ground (correcting a move) is an ordinary tap.
          tap(g.p, g.sample);
        }
        break;
      }
      case 'longPress':
        // The lasso itself starts on the drag that follows; nothing to emit yet.
        break;
      case 'dragStart': {
        const purpose = purposeFor(g.sample.kind, g.sample, g.from, g.afterLongPress);
        drag = {
          purpose,
          shift: g.sample.shift,
          from: g.from,
          to: g.p,
          points: purpose === 'lasso' || purpose === 'paint' ? [g.from] : [],
        };
        extend(drag, g.p);
        // The drag threshold has already been crossed; pan by that distance so it does not lag.
        if (purpose === 'pan')
          emit({ type: 'cameraPan', dx: g.p.x - g.from.x, dy: g.p.y - g.from.y, t: g.sample.t });
        break;
      }
      case 'dragMove':
        if (drag === undefined) break;
        extend(drag, g.p);
        if (drag.purpose === 'pan') emit({ type: 'cameraPan', dx: g.dx, dy: g.dy, t: g.t });
        break;
      case 'dragEnd':
        if (drag === undefined) break;
        extend(drag, g.p);
        finish(drag, g.t);
        drag = undefined;
        break;
      case 'dragCancel':
        drag = undefined;
        break;
      case 'pinch':
        drag = undefined;
        emit({ type: 'cameraZoom', factor: g.factor, focus: g.focus });
        if (g.dx !== 0 || g.dy !== 0) emit({ type: 'cameraPan', dx: g.dx, dy: g.dy });
        break;
      case 'pinchEnd':
        break;
      case 'wheel':
        emit({ type: 'cameraZoom', factor: g.factor, focus: g.focus });
        break;
    }
  }

  return {
    gesture,
    modes,
    setMode,
    toggleMode(name) {
      setMode(name, !modes[name]);
    },
    armAttackMove() {
      setMode('attackMove', true);
    },
    preview() {
      if (drag === undefined || drag.purpose === 'pan') return null;
      return { purpose: drag.purpose, from: drag.from, to: drag.to, points: drag.points };
    },
  };
}
