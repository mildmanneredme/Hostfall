import type { Selection } from './selection';
import type { SquadTable } from './squadTable';
import type { HitKind, Point, PointerKind, Shape } from './types';

/**
 * Picking (M4-T3): which squad is under a screen point, and which squads are inside a box or
 * lasso. It works on the squad table (bounds from the snapshot) and the camera's ground mapping,
 * so there are no raycasts against unit meshes and it behaves the same at every zoom stop.
 */

/** The camera as picking sees it: screen pixels to ground metres and back. */
export interface GroundView {
  toWorld(px: number, py: number, out: { x: number; z: number }): void;
  toScreen(x: number, z: number, out: { x: number; y: number }): void;
  /** Screen pixels per ground metre along x and along z (they differ with the camera pitch). */
  readonly pixelsPerMetreX: number;
  readonly pixelsPerMetreZ: number;
}

/** A squad's hit area is at least this many CSS px across from its centre (half size). */
export const MIN_HIT_HALF_PX: Readonly<Record<PointerKind, number>> = { mouse: 12, touch: 24 };
/** Margin around the soldiers themselves, in metres (a soldier has a body). */
export const HIT_MARGIN_M = 1.5;
/** Touch taps on squads closer than this on screen open the overlap chooser. */
export const CHOOSER_PX = 44;
export const MAX_CANDIDATES = 8;

export interface Candidate {
  id: number;
  /** Screen distance from the pointer to the squad centre, px. */
  distancePx: number;
  /** Squad centre on screen, px. */
  x: number;
  y: number;
}

export interface Picker {
  /** The squad under the point, or -1. Candidates are filled nearest first. */
  pick(px: number, py: number, kind: PointerKind): number;
  readonly candidates: readonly Candidate[];
  candidateCount: number;
  hitKind(px: number, py: number, kind: PointerKind): HitKind;
  /** Own squads with their centre inside the shape, appended to `out` in ascending id. */
  inShape(shape: Shape, out: number[]): void;
}

export function createPicker(
  table: SquadTable,
  view: GroundView,
  selection: Selection,
  localPlayer: () => number,
): Picker {
  const cands: Candidate[] = Array.from({ length: MAX_CANDIDATES }, () => ({
    id: -1,
    distancePx: 0,
    x: 0,
    y: 0,
  }));
  const w = { x: 0, z: 0 };
  const s = { x: 0, y: 0 };

  function pick(px: number, py: number, kind: PointerKind): number {
    view.toWorld(px, py, w);
    const half = MIN_HIT_HALF_PX[kind];
    const padX = half / view.pixelsPerMetreX;
    const padZ = half / view.pixelsPerMetreZ;
    let n = 0;
    for (let k = 0; k < table.present; k++) {
      const id = table.active[k]!;
      // Half the squad's extent, or the minimum touch size when the squad is tiny on screen.
      const ex = Math.max((table.maxX[id]! - table.minX[id]!) / 2 + HIT_MARGIN_M, padX);
      const ez = Math.max((table.maxZ[id]! - table.minZ[id]!) / 2 + HIT_MARGIN_M, padZ);
      const cx = table.centreX(id);
      const cz = table.centreZ(id);
      if (Math.abs(w.x - cx) > ex || Math.abs(w.z - cz) > ez) continue;
      view.toScreen(cx, cz, s);
      const d = Math.hypot(s.x - px, s.y - py);
      // Insert sorted by distance, keeping the nearest MAX_CANDIDATES.
      let at = n;
      while (at > 0 && cands[at - 1]!.distancePx > d) at--;
      if (at >= MAX_CANDIDATES) continue;
      const last = Math.min(n, MAX_CANDIDATES - 1);
      for (let j = last; j > at; j--) {
        const a = cands[j]!;
        const b = cands[j - 1]!;
        a.id = b.id;
        a.distancePx = b.distancePx;
        a.x = b.x;
        a.y = b.y;
      }
      const c = cands[at]!;
      c.id = id;
      c.distancePx = d;
      c.x = s.x;
      c.y = s.y;
      if (n < MAX_CANDIDATES) n++;
    }
    picker.candidateCount = n;
    return n > 0 ? cands[0]!.id : -1;
  }

  function hitKind(px: number, py: number, kind: PointerKind): HitKind {
    const id = pick(px, py, kind);
    if (id < 0) return 'none';
    if (table.owner[id] !== localPlayer()) return 'enemy';
    return selection.has(id) ? 'selectedSquad' : 'squad';
  }

  function inShape(shape: Shape, out: number[]): void {
    const me = localPlayer();
    let x0 = 0;
    let x1 = 0;
    let z0 = 0;
    let z1 = 0;
    if (shape.kind === 'rect') {
      view.toWorld(Math.min(shape.x0, shape.x1), Math.min(shape.y0, shape.y1), w);
      x0 = w.x;
      z0 = w.z;
      view.toWorld(Math.max(shape.x0, shape.x1), Math.max(shape.y0, shape.y1), w);
      x1 = w.x;
      z1 = w.z;
    }
    for (let k = 0; k < table.present; k++) {
      const id = table.active[k]!;
      if (table.owner[id] !== me) continue;
      const cx = table.centreX(id);
      const cz = table.centreZ(id);
      if (shape.kind === 'rect') {
        if (cx >= x0 && cx <= x1 && cz >= z0 && cz <= z1) out.push(id);
      } else {
        // Compare in screen space, where the lasso was drawn.
        view.toScreen(cx, cz, s);
        if (insidePolygon(s.x, s.y, shape.points)) out.push(id);
      }
    }
  }

  const picker: Picker & { candidateCount: number } = {
    pick,
    candidates: cands,
    candidateCount: 0,
    hitKind,
    inShape,
  };
  return picker;
}

/** Even-odd point in polygon test. Fewer than three points encloses nothing. */
export function insidePolygon(x: number, y: number, pts: readonly Point[]): boolean {
  if (pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
