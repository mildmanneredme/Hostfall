/** Spatial hash cell edge: 4 m in Q8 (1 m = 256), a power of two so lookups are shifts. */
export const HASH_SHIFT = 10;
export const HASH_CELL_Q8 = 1 << HASH_SHIFT;

/**
 * Uniform grid over the map, rebuilt each tick by a stable counting sort into flat arrays
 * (docs/03 4.4). Nothing here allocates after creation.
 */
export interface SpatialHash {
  readonly cols: number;
  readonly rows: number;
  /** `cellStart[c] .. cellStart[c + 1]` is the slice of `items` holding cell c. */
  readonly cellStart: Int32Array;
  /** Soldier indices grouped by cell, ascending within a cell. */
  readonly items: Int32Array;
  /** Scratch: cell of each soldier. */
  readonly cellOf: Int32Array;
  /** Scratch: write cursor per cell. */
  readonly cursor: Int32Array;
  count: number;
}

export function createSpatialHash(mapX: number, mapZ: number, capacity: number): SpatialHash {
  const cols = Math.max(1, (mapX + HASH_CELL_Q8 - 1) >> HASH_SHIFT);
  const rows = Math.max(1, (mapZ + HASH_CELL_Q8 - 1) >> HASH_SHIFT);
  return {
    cols,
    rows,
    cellStart: new Int32Array(cols * rows + 1),
    items: new Int32Array(capacity),
    cellOf: new Int32Array(capacity),
    cursor: new Int32Array(cols * rows),
    count: 0,
  };
}

function clampCol(h: SpatialHash, x: number): number {
  const c = x >> HASH_SHIFT;
  return c < 0 ? 0 : c >= h.cols ? h.cols - 1 : c;
}

function clampRow(h: SpatialHash, z: number): number {
  const r = z >> HASH_SHIFT;
  return r < 0 ? 0 : r >= h.rows ? h.rows - 1 : r;
}

/** Rebuilds the hash from the first `count` soldiers' positions. Positions outside clamp to the edge. */
export function rebuildSpatialHash(
  h: SpatialHash,
  posX: Int32Array,
  posZ: Int32Array,
  count: number,
): void {
  const { cellStart, items, cellOf, cursor } = h;
  const cells = h.cols * h.rows;
  cellStart.fill(0);
  for (let i = 0; i < count; i++) {
    const c = clampRow(h, posZ[i]!) * h.cols + clampCol(h, posX[i]!);
    cellOf[i] = c;
    cellStart[c + 1]!++;
  }
  for (let c = 0; c < cells; c++) cellStart[c + 1] = cellStart[c + 1]! + cellStart[c]!;
  for (let c = 0; c < cells; c++) cursor[c] = cellStart[c]!;
  for (let i = 0; i < count; i++) {
    const c = cellOf[i]!;
    items[cursor[c]!++] = i;
  }
  h.count = count;
}

/**
 * Writes the indices of soldiers within `radius` (Q8) of (x, z) into `out` and returns how many
 * were found (at most `out.length`). Order is cell row by row, then ascending index, so it is
 * deterministic. Uses squared integer distance; `radius` up to about 11,000 (43 m) fits Int32.
 */
export function queryRadius(
  h: SpatialHash,
  posX: Int32Array,
  posZ: Int32Array,
  x: number,
  z: number,
  radius: number,
  out: Int32Array,
): number {
  const c0 = clampCol(h, x - radius);
  const c1 = clampCol(h, x + radius);
  const r0 = clampRow(h, z - radius);
  const r1 = clampRow(h, z + radius);
  const r2 = radius * radius;
  let n = 0;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const cell = r * h.cols + c;
      const end = h.cellStart[cell + 1]!;
      for (let k = h.cellStart[cell]!; k < end; k++) {
        const i = h.items[k]!;
        const dx = posX[i]! - x;
        const dz = posZ[i]! - z;
        if (dx * dx + dz * dz <= r2) {
          if (n >= out.length) return n;
          out[n++] = i;
        }
      }
    }
  }
  return n;
}
