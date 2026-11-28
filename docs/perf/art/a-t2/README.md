# A-T2: terrain layers, baked light, detail maps

Emulated only: headless Chromium, software GL (SwiftShader), 1280x720, dpr 1, in a cloud
container. Software GL runs fragment shaders on the CPU, so the frame times say that per-fragment
cost went up, not what a phone does. Real-device numbers are still to be measured.

Before shots are A-T1's `after-*` images; after shots come from `npm run shots` on this branch.

## clash, 10,000 soldiers (software GL)

| Preset / zoom | Calls | Triangles | Frame ms, before | Frame ms, after |
| --- | --- | --- | --- | --- |
| Low / battle | 8 | 31,232 | 113 | 159 |
| Medium / battle | 8 | 31,232 | 215 | 271 |
| High / fit | 8 | 38,432 | 256 | 413 |

Draw calls and triangles are unchanged (the baked light is one texture, no new geometry).
Per-fragment cost rises about 25 to 60 percent on software GL: more terrain layers, two detail
samples, one baked-light sample on terrain, soldiers and impostors.

## Bake time

`bakeLight` (CPU, heightfield to RGBA8, soft horizon march and 8-direction AO): about 246 ms at
1 m texels on the 384 m map in this container. The mobile target is 300 ms, so this is close; it
runs once at load. Moving it to the sim worker or halving the texel density is the next step if a
phone measures over budget.

## Also in this PR

- Fix: Medium and High drew only the haze colour. A-T1's overlay pass (icons after the post
  pass) rendered with a Color scene background, which forces a clear even with autoClear off and
  wiped the graded frame. The background is lifted for that draw. New e2e test per preset
  checks the frame is not one flat colour (it fails without the fix on Medium and High).
- `npm run shots` waits longer on Medium and High before the screenshot.
