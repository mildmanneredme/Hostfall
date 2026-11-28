import type { MapDef, Point } from '../../data/maps';
import { buildNavGrid, cellOfPoint, COST_BLOCKED, type NavGrid } from './grid';

/** Resource sites may differ in walking distance by this fraction between players (docs/03 8). */
export const SYMMETRY_TOLERANCE = 0.15;

/**
 * Walking distance in steps from `from` to every cell (orthogonal moves, breadth first), -1
 * where unreachable. Used by the validator only: it allocates, so it never runs in the tick.
 */
export function walkDistances(g: NavGrid, from: number): Int32Array {
  const dist = new Int32Array(g.cells * g.cells).fill(-1);
  const queue = new Int32Array(g.cells * g.cells);
  let head = 0;
  let tail = 0;
  dist[from] = 0;
  queue[tail++] = from;
  while (head < tail) {
    const c = queue[head++]!;
    const cx = c % g.cells;
    const cz = (c - cx) / g.cells;
    const d = dist[c]! + 1;
    const visit = (nx: number, nz: number): void => {
      if (nx < 0 || nz < 0 || nx >= g.cells || nz >= g.cells) return;
      const n = nz * g.cells + nx;
      if (dist[n] !== -1 || g.cost[n] === COST_BLOCKED) return;
      dist[n] = d;
      queue[tail++] = n;
    };
    visit(cx - 1, cz);
    visit(cx + 1, cz);
    visit(cx, cz - 1);
    visit(cx, cz + 1);
  }
  return dist;
}

function checkPoint(g: NavGrid, what: string, p: Point, errors: string[]): number {
  const c = cellOfPoint(g, p);
  if (c < 0) {
    errors.push(`${what} (${p.x}, ${p.z}) is outside the map`);
    return -1;
  }
  if (g.cost[c] === COST_BLOCKED) {
    errors.push(`${what} (${p.x}, ${p.z}) is on impassable ground`);
    return -1;
  }
  return c;
}

/**
 * Returns every problem found with a map (empty when valid): sites outside the map or on
 * impassable ground, start positions that cannot reach each other, Wellsprings no start can
 * reach, and Wellspring distances that favour one player beyond SYMMETRY_TOLERANCE.
 */
export function validateMap(map: MapDef): string[] {
  const errors: string[] = [];
  if (map.starts.length < 2) errors.push('a map needs at least two start positions');
  const g = buildNavGrid(map);
  const starts = map.starts.map((p, i) => checkPoint(g, `start ${i}`, p, errors));
  const sites = map.wellsprings.map((p, i) => checkPoint(g, `wellspring ${i}`, p, errors));
  if (errors.length > 0) return errors;

  const fields = starts.map((c) => walkDistances(g, c));
  const first = fields[0]!;
  starts.forEach((c, i) => {
    if (i > 0 && first[c] === -1) errors.push(`start ${i} is unreachable from start 0`);
  });
  sites.forEach((c, s) => {
    const dists = fields.map((f) => f[c]!);
    if (dists.some((d) => d === -1)) {
      errors.push(`wellspring ${s} is unreachable from at least one start`);
      return;
    }
  });
  if (errors.length > 0) return errors;

  // Fairness: every Wellspring's nearest-start distance should be matched by a Wellspring
  // that is as close to each other player, so compare the sorted distance lists per player.
  const sorted = fields.map((f) => sites.map((c) => f[c]!).sort((a, b) => a - b));
  const base = sorted[0]!;
  sorted.forEach((list, p) => {
    if (p === 0) return;
    list.forEach((d, k) => {
      const ref = base[k]!;
      if (Math.abs(d - ref) > ref * SYMMETRY_TOLERANCE) {
        errors.push(
          `wellspring distances are not symmetric: player ${p} rank ${k} is ${d} steps, player 0 is ${ref}`,
        );
      }
    });
  });
  return errors;
}
