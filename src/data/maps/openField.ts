import { CellClass, type MapDef } from './types';

/** 768 m square, mostly open, with rough patches and cover groves. Two players, mirrored. */
export const OPEN_FIELD: MapDef = {
  id: 'open-field',
  name: 'Open Field',
  cells: 384,
  cellM: 2,
  seed: 11,
  noiseM: 6,
  hills: [
    { x: 384, z: 384, r: 120, h: 10 },
    { x: 150, z: 600, r: 90, h: 8 },
    { x: 618, z: 168, r: 90, h: 8 },
  ],
  features: [
    { kind: CellClass.Rough, shape: 'circle', x: 250, z: 250, r: 60 },
    { kind: CellClass.Rough, shape: 'circle', x: 518, z: 518, r: 60 },
    { kind: CellClass.Cover, shape: 'circle', x: 384, z: 300, r: 28 },
    { kind: CellClass.Cover, shape: 'circle', x: 384, z: 468, r: 28 },
    { kind: CellClass.Cover, shape: 'rect', x0: 120, z0: 380, x1: 180, z1: 420 },
    { kind: CellClass.Cover, shape: 'rect', x0: 588, z0: 348, x1: 648, z1: 388 },
    { kind: CellClass.Blocked, shape: 'circle', x: 384, z: 384, r: 22 },
    { kind: CellClass.Blocked, shape: 'circle', x: 200, z: 130, r: 14 },
    { kind: CellClass.Blocked, shape: 'circle', x: 568, z: 638, r: 14 },
  ],
  starts: [
    { x: 100, z: 100 },
    { x: 668, z: 668 },
  ],
  wellsprings: [
    { x: 160, z: 200 },
    { x: 608, z: 568 },
    { x: 384, z: 120 },
    { x: 384, z: 648 },
  ],
};
