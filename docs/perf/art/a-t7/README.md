# A-T7: decoration and grass

Shots are `npm run shots` on software GL (emulated; same pixels as a GPU up to filtering, timings are not device timings). Baseline for comparison: `docs/perf/art/a-t4`.

| File | View |
| --- | --- |
| `strategic-*.jpg`, `theatre-*.jpg` | forests, rocks and their baked shadows |
| `battle-*.jpg`, `close-*.jpg` | grass and rocks around the fight, trees at the edges |

## What it is
- `render/decor/scatter.ts`: deterministic jittered-grid scatter (4 m cells) of conifers, broadleaf trees and rocks. A forest-mask noise makes stands, slopes above 0.7 stay bare, the middle fifth of the map is kept open for battle, rocks favour steep ground. Each placement has a priority, so Low keeps a subset of Medium and High adds to it (density 0.5, 1, 1.5). Same seed gives the same scatter (test).
- `render/decor/models.ts`: procedural models with two LODs. Conifer 72 / 21 triangles, broadleaf 252 / 26, rock 80 / 20.
- `render/decor/decor.ts`: three instanced draws (one per kind, the LOD in use), placements sorted by 32 m chunk and compacted to the padded view rectangle, so only visible chunks upload. LOD0 at view widths up to 120 m (Close, Battle), LOD1 beyond and always on Low.
- Grass: one draw, no instance data. Instance i is a cell of a window around the camera; the vertex shader jitters it, stands it on the terrain, thins it on slopes, in rocks and at the window edge, and bends it with the wind clock. Only at view widths up to 110 m. Medium 84 x 84 clumps, High 132 x 132, Low none. Three blades of three triangles per clump.
- Wind sways crowns from `uHazeParams.w`, so `time=` freezes it.
- The light bake takes the canopies as occluders (`canopyHeights`), so forests cast long baked shadows and the forest floor is darker. The bake uses the sparsest density any preset draws (Low's); every preset draws a superset, so there are no phantom shadows. The receiver is the ground, so the floor under a crown is shaded.

## Numbers (emulated, software GL, about 20% noise)
| Scene | Calls | Triangles | Frame ms |
| --- | --- | --- | --- |
| vista Theatre Low | 12 | 63k | 250 |
| vista Theatre Medium | 12 | 87k | 374 |
| vista Theatre High | 12 | 101k | 399 |
| vista Battle Medium (grass on) | 13 | 99k | 351 |
| clash Battle Low | 12 | 32k | 181 |
| clash Medium fit / Close | 12 / 15 | 100k / 420k | 376 / 344 |
| clash High fit | 12 | 119k | 426 |
| clash Low pan | 12 | 70k | 258 |

Decoration adds at most 4 draw calls (3 kinds plus grass; budget 6). Scenery on the whole map at Low's density and coarse LOD is under 60k triangles (test). Medium Close with shadows stays under the 600k limit. The scenery does not cast into the sun shadow map; the baked shadows cover it.

## Not done / needs a device
- Real-device frame times. Light bake time on the main thread grew a little with the canopy lookup; still to be measured on a phone.
- Scenery does not cast real-time shadows (cut-order rule); trees and rocks receive them.
- Procedural models only; glTF import is A-T11.
