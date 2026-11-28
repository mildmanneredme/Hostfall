import { CellClass, type Feature, type MapDef, type Point } from '../../data/maps';

/** Path cost of stepping into a cell of each class (orthogonal step; diagonals use 1.5x). */
export const COST_OPEN = 10;
export const COST_ROUGH = 20;
/** Cost value stored for impassable cells. Never read as a cost: check `passable` first. */
export const COST_BLOCKED = 255;

/**
 * The nav grid: one cell per `cellM` metres. `cls` holds the CellClass and `cost` the step
 * cost per cell. Faction layers (docs/03 4.4) will be parallel arrays of the same size.
 */
export interface NavGrid {
  readonly cells: number;
  readonly cellM: number;
  readonly cls: Uint8Array;
  readonly cost: Uint8Array;
}

function inFeature(f: Feature, cx: number, cz: number, cellM: number): boolean {
  // Cell centre in doubled metres keeps the maths integer: (2c + 1) * cellM / 2 metres.
  const x2 = (2 * cx + 1) * cellM;
  const z2 = (2 * cz + 1) * cellM;
  if (f.shape === 'rect') {
    return x2 >= 2 * f.x0 && x2 < 2 * f.x1 && z2 >= 2 * f.z0 && z2 < 2 * f.z1;
  }
  const dx = x2 - 2 * f.x;
  const dz = z2 - 2 * f.z;
  return dx * dx + dz * dz <= 4 * f.r * f.r;
}

function costOf(cls: number): number {
  if (cls === CellClass.Blocked) return COST_BLOCKED;
  return cls === CellClass.Rough ? COST_ROUGH : COST_OPEN;
}

/** Rasterizes a map's features (in order, later wins) into a nav grid. Integer maths only. */
export function buildNavGrid(map: MapDef): NavGrid {
  const { cells, cellM } = map;
  const cls = new Uint8Array(cells * cells);
  const cost = new Uint8Array(cells * cells).fill(COST_OPEN);
  for (const f of map.features) {
    for (let cz = 0; cz < cells; cz++) {
      for (let cx = 0; cx < cells; cx++) {
        if (inFeature(f, cx, cz, cellM)) {
          const i = cz * cells + cx;
          cls[i] = f.kind;
          cost[i] = costOf(f.kind);
        }
      }
    }
  }
  return { cells, cellM, cls, cost };
}

/** The impassable border: cells outside the map count as blocked. */
export function passableCell(g: NavGrid, cx: number, cz: number): boolean {
  if (cx < 0 || cz < 0 || cx >= g.cells || cz >= g.cells) return false;
  return g.cls[cz * g.cells + cx] !== CellClass.Blocked;
}

/** Cell index of a position in whole metres, or -1 outside the map. */
export function cellOfMetres(g: NavGrid, x: number, z: number): number {
  const cx = Math.floor(x / g.cellM);
  const cz = Math.floor(z / g.cellM);
  if (cx < 0 || cz < 0 || cx >= g.cells || cz >= g.cells) return -1;
  return cz * g.cells + cx;
}

/** Cell index of a point (metres), or -1 outside the map. */
export function cellOfPoint(g: NavGrid, p: Point): number {
  return cellOfMetres(g, p.x, p.z);
}
