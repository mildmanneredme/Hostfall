import type { Selection } from './selection';
import type { SquadTable } from './squadTable';
import type { HitKind, Point, PointerKind, Shape } from './types';

/**
 * Picking (M4-T3): which squad is under a screen point, and which squads are inside a box or
 * lasso. It works on the squad table (bounds from the snapshot) and the camera's ground mapping,
 * so there are no raycasts against unit meshes and it behaves the same at every zoom stop.
 */

/**
 * The camera as picking sees it. `toWorld` maps a screen point onto the flat ground plane (for
 * orders, which name a ground position). `toScreen` is height-aware: it projects the point on the
 * terrain, which is where squads are drawn. All picking and box selection is done in screen
 * space against those projections, so a squad on a hill is hit where it is seen.
 */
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
  pick(px: number, py: number, kind: PointerKind, ownOnly?: boolean): number;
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
  const s = { x: 0, y: 0 };

  function pick(px: number, py: number, kind: PointerKind, ownOnly = false): number {
    const half = MIN_HIT_HALF_PX[kind];
    const me = localPlayer();
    let n = 0;
    for (let k = 0; k < table.present; k++) {
      const id = table.active[k]!;
      if (ownOnly && table.owner[id] !== me) continue;
      // Half the squad's extent plus a margin, or the minimum touch size when it is tiny on screen.
      const ex = Math.max(
        ((table.maxX[id]! - table.minX[id]!) / 2 + HIT_MARGIN_M) * view.pixelsPerMetreX,
        half,
      );
      const ez = Math.max(
        ((table.maxZ[id]! - table.minZ[id]!) / 2 + HIT_MARGIN_M) * view.pixelsPerMetreZ,
        half,
      );
      view.toScreen(table.centreX(id), table.centreZ(id), s);
      if (Math.abs(s.x - px) > ex || Math.abs(s.y - py) > ez) continue;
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
    const x0 = shape.kind === 'rect' ? Math.min(shape.x0, shape.x1) : 0;
    const x1 = shape.kind === 'rect' ? Math.max(shape.x0, shape.x1) : 0;
    const y0 = shape.kind === 'rect' ? Math.min(shape.y0, shape.y1) : 0;
    const y1 = shape.kind === 'rect' ? Math.max(shape.y0, shape.y1) : 0;
    for (let k = 0; k < table.present; k++) {
      const id = table.active[k]!;
      if (table.owner[id] !== me) continue;
      // Compare in screen space, where the box or lasso was drawn and the squad is seen.
      view.toScreen(table.centreX(id), table.centreZ(id), s);
      if (shape.kind === 'rect') {
        if (s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1) out.push(id);
      } else if (insidePolygon(s.x, s.y, shape.points)) out.push(id);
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
