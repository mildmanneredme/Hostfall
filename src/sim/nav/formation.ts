import { cos, isqrt, sin, TURN } from '../core/fixed';

/** Formation types, stored in `squads.formation`. */
export const Formation = { Line: 0, Column: 1, Wedge: 2, Blob: 3, Ring: 4 } as const;
export type Formation = (typeof Formation)[keyof typeof Formation];
export const FORMATION_COUNT = 5;

/** Soldier spacing, Q8 metres (1.8 m). */
export const SPACING = 461;
const LINE_COLS = 25;
const COLUMN_COLS = 4;

/** Block columns for `n` soldiers in a square-ish blob. */
function blobCols(n: number): number {
  const c = isqrt(n);
  return c * c >= n ? c : c + 1;
}

function wedgeRows(n: number): number {
  // Smallest r with r(r+1)/2 >= n.
  const r = (isqrt(8 * n + 1) - 1) >> 1;
  return (r * (r + 1)) / 2 >= n ? r : r + 1;
}

function ringRadius(n: number): number {
  // Circumference n * SPACING, radius = circumference / 2pi (6.2832 ~ 6434 / 1024).
  const r = Math.floor((n * SPACING * 1024) / 6434);
  return r < 2 * SPACING ? 2 * SPACING : r;
}

/** Widest rank of the formation in soldiers when it has room, so callers can compare with the room. */
export function naturalWidth(formation: number, n: number): number {
  switch (formation) {
    case Formation.Column:
      return Math.min(n, COLUMN_COLS);
    case Formation.Wedge:
      return wedgeRows(n);
    case Formation.Blob:
      return blobCols(n);
    case Formation.Ring:
      return Math.floor((2 * ringRadius(n)) / SPACING) + 1;
    default:
      return Math.min(n, LINE_COLS);
  }
}

/** Block layout with `cols` soldiers per rank: slot k goes to rank k / cols, column k % cols. */
function block(n: number, cols: number, k: number, out: Int32Array): void {
  const ranks = Math.floor((n + cols - 1) / cols);
  const col = k % cols;
  const rank = (k - col) / cols;
  // Centre the block on the squad centre; ranks run backwards from the front.
  out[0] = ((ranks - 1 - 2 * rank) * SPACING) >> 1;
  out[1] = ((2 * col - (cols - 1)) * SPACING) >> 1;
}

/**
 * Local offset of slot `k` of `n` as (forward, lateral) in Q8 metres, written to `out[0]` and
 * `out[1]`. `room` is the most soldiers that fit side by side; a formation wider than that
 * degrades to a block of `room` columns, so squads narrow in chokes and widen again after.
 */
export function slotOffset(
  formation: number,
  n: number,
  room: number,
  k: number,
  out: Int32Array,
): void {
  const fit = room < 1 ? 1 : room;
  if (naturalWidth(formation, n) > fit) return block(n, fit, k, out);
  switch (formation) {
    case Formation.Column:
      return block(n, COLUMN_COLS < n ? COLUMN_COLS : n, k, out);
    case Formation.Blob:
      return block(n, blobCols(n), k, out);
    case Formation.Wedge: {
      const rows = wedgeRows(n);
      const row = (isqrt(8 * k + 1) - 1) >> 1;
      const idx = k - (row * (row + 1)) / 2;
      out[0] = ((rows - 1 - 2 * row) * SPACING) >> 1;
      out[1] = ((2 * idx - row) * SPACING) >> 1;
      return;
    }
    case Formation.Ring: {
      const r = ringRadius(n);
      const a = Math.floor((k * TURN) / n);
      out[0] = (r * cos(a)) >> 16;
      out[1] = (r * sin(a)) >> 16;
      return;
    }
    default:
      return block(n, naturalWidth(Formation.Line, n), k, out);
  }
}

/** Soldiers that fit side by side in `widthQ8` (Q8 metres). */
export function roomForWidth(widthQ8: number): number {
  return Math.floor(widthQ8 / SPACING);
}
