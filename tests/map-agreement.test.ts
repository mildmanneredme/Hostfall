import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/data/maps';
import { featureCovers } from '../src/render/terrain/terrain';
import { buildNavGrid } from '../src/sim/nav/grid';

// The renderer paints the feature mask with its own copy of the cell rule; the sim's nav grid
// is the truth. They must agree on every cell of every shipped map.
describe.each(MAPS.map((m) => [m.id, m] as const))(
  'render mask matches nav grid: %s',
  (_id, map) => {
    it('agrees on every cell', () => {
      const grid = buildNavGrid(map);
      const mask = new Uint8Array(map.cells * map.cells);
      for (const f of map.features) {
        for (let cz = 0; cz < map.cells; cz++) {
          for (let cx = 0; cx < map.cells; cx++) {
            if (featureCovers(f, cx, cz, map.cellM)) mask[cz * map.cells + cx] = f.kind;
          }
        }
      }
      expect(mask).toEqual(grid.cls);
    });
  },
);
