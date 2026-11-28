# A-T6: grounding and standards

Shots are `npm run shots` on software GL (emulated; same pixels as a GPU up to filtering, timings are not device timings): `close-*`, `battle-*` and `theatre-*` on Low and Medium. Compare with `docs/perf/art/a-t7`, where soldiers have only the sun shadow map (Medium) or no shadow at all (Low).

## What it is
- **Blob shadows** (`render/units/grounding.ts`): one instanced quad per drawn soldier in one draw call, stretched away from the sun by the soldier's height over the tangent of the sun's elevation, soft radial falloff, lowered where the baked light already shadows the ground. Shown at L2 on every preset, at L0 and L1 only where there is no sun shadow map (Low), never at L3. Soldiers and blobs interpolate with the same `uAlpha`.
- **Squad standards**: one banner per squad in one draw call (a 4-sided pole and a 5-segment cloth strip, 22 triangles), at the middle of the squad's bounds, gliding between snapshots like the soldiers. Team-coloured cloth with one of eight per-player sigils (disc, chevron, diamond, cross, bars, wedge, ring, slash) and a gold hem, a travelling wave plus billow for the sway, lit through the shared PBR chunk. Hidden at L3 and when the squad is culled. A depth-only twin on the shadow layer makes the banners cast into the sun shadow map at L0 and L1 on Medium and High (a third call, in the shadow pass only).
- Buffers are written only inside `applySnapshot` and the re-cull, together with the unit buffers (test: versions do not change across frames).

## Numbers (emulated, software GL, about 20% noise)
| Scene | Calls | Triangles | Frame ms |
| --- | --- | --- | --- |
| clash Battle Low | 12 | 46k | 193 (181 before) |
| clash Medium fit | 14 | 86k | 428 |
| clash High fit | 14 | 96k | 418 |
| clash Medium Close (shadow pass included) | 17 | 420k | 309 |
| vista Theatre Low / Medium / High | 14 / 14 / 14 | 70k / 77k / 84k | 302 / 426 / 403 |
| clash Low pan | 14 | 74k | 303 |

Grounding adds 2 draw calls (budget 2). Blobs cost 2 triangles per drawn soldier (20k at 10,000), which is where Low's extra triangles come from.

## Not done / needs a device
- Real-device frame times: the blob pass is one alpha-blended quad per soldier, so overdraw in dense ranks is the thing to watch on a phone.
- The Skein crest (a glowing crest instead of a banner) and faction-specific banner shapes arrive with A-T5, when the renderer knows the faction per squad; every squad carries the cloth banner for now.
