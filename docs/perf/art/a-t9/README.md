# A-T9: particles

`particle-kinds.png` is the app at Close zoom with 12 particles of each kind emitted by hand at the map centre: white dots are ambient motes, pale streaks are march dust, teal columns are Skein spores, orange trails are Kilnborn embers. Software GL (emulated), so the clock runs at 2 to 4 fps and time-driven emitters under-emit in shots.

## What it is
- **Pool** (`render/fx/particles.ts`): one ring buffer of 4,000 particles (12 floats each, three instanced attributes), one mesh `fx-particles` = one draw call, transparent, no depth write. Position, fade, growth and flicker come from `uTime - birth` in the vertex shader, so nothing is rewritten per frame. The pool never grows: a full ring overwrites the oldest particle, and `setBudget` only limits how many are live (500 Low, 1,500 Medium, 4,000 High).
- **Emitters** (`render/fx/fx.ts`): ambient motes over the view, march dust behind each moving squad, Skein spores and Kilnborn embers around squads of that faction. A deterministic counter hash replaces `Math.random`, there are no closures or allocation in `update`, and emission shares the budget by family (motes 20%, dust 45%, spores 15%, embers 20%). Nothing emits when the view is wider than 220 world units or when the clock is frozen.
- **Squad feed**: `UnitRenderer.squads` exposes each standing squad's centre, last step and faction (no per-soldier data), filled in `applySnapshot`.
- **API for M5-T5**: `fx.particles.emit(kind, x, z, height, vx, vh, vz, life, size, seed, now)`.

## Numbers (emulated, software GL, about 20% noise)
| Scene | Calls | Triangles (max) | Budget |
| --- | --- | --- | --- |
| pan Medium, Compact | 20 | 474k | 600k |
| pan Medium, Skein both | 20 | 489k | 600k |
| pan Low, Compact | 15 | 171k | 300k |
| pan High, Compact | 20 | 782k | none |
| clash Medium Close, 2,000 soldiers | 14 | 152k | 600k |

The particle mesh adds one draw call and two triangles per live particle (at most 3k on Medium, 8k on High). The e2e draw-call helper now counts it. Full e2e suite: 36 passed.

## Not done / needs a device
- Real-device cost of 4,000 blended quads on High; overdraw was not measured on a GPU.
- Bloom on the embers waits for A-T8 (the HDR colour is already there).
- Dust and embers were checked with hand-emitted particles; in the scripted clash on software GL the squads move only about 2 s before contact, so the shots show few of them.
- On the live map some squads start under tree canopy, which hides them and their dust (decoration placement, not fx).
