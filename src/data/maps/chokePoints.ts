import { CellClass, type MapDef } from './types';

/**
 * 768 m square. A wall of impassable ground splits the map along the diagonal band
 * between the two start corners, with three gaps (a wide pass and two narrow ones).
 * Squads must queue and re-form at the gaps (M3-T4 acceptance map).
 */
export const CHOKE_POINTS: MapDef = {
  id: 'choke-points',
  name: 'Choke Points',
  cells: 384,
  cellM: 2,
  seed: 23,
  noiseM: 4,
  hills: [
    { x: 384, z: 384, r: 100, h: 6 },
    { x: 100, z: 668, r: 80, h: 10 },
    { x: 668, z: 100, r: 80, h: 10 },
  ],
  features: [
    // Two horizontal wall segments with gaps at x 150..190 (narrow), 340..440 (wide), 590..620.
    { kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: 372, x1: 150, z1: 396 },
    { kind: CellClass.Blocked, shape: 'rect', x0: 190, z0: 372, x1: 340, z1: 396 },
    { kind: CellClass.Blocked, shape: 'rect', x0: 440, z0: 372, x1: 590, z1: 396 },
    { kind: CellClass.Blocked, shape: 'rect', x0: 620, z0: 372, x1: 768, z1: 396 },
    { kind: CellClass.Rough, shape: 'rect', x0: 130, z0: 340, x1: 210, z1: 430 },
    { kind: CellClass.Rough, shape: 'rect', x0: 570, z0: 340, x1: 650, z1: 430 },
    { kind: CellClass.Cover, shape: 'circle', x: 384, z: 330, r: 24 },
    { kind: CellClass.Cover, shape: 'circle', x: 384, z: 438, r: 24 },
    { kind: CellClass.Cover, shape: 'circle', x: 200, z: 200, r: 30 },
    { kind: CellClass.Cover, shape: 'circle', x: 568, z: 568, r: 30 },
  ],
  starts: [
    { x: 100, z: 100 },
    { x: 668, z: 668 },
  ],
  wellsprings: [
    { x: 160, z: 260 },
    { x: 608, z: 508 },
    { x: 384, z: 250 },
    { x: 384, z: 518 },
  ],
};
