# A-T1 look foundation: shots and numbers

All emulated: headless Chromium on software GL (SwiftShader) in a cloud container, 1280 by 720,
pixel ratio 1, `npm run shots` (`scene=vista`, frozen at `time=5`). Real-device results are not
available from a container. "Before" is this branch just before the look change (same vista scene,
M1 materials); "after" is the A-T1 commit.

`clash`, 10,000 soldiers, `zoom=fit|battle|theatre`, 3 s measured after 1 s warm-up, software GL
(frame times only show relative fragment cost, not device speed). "Before" is `main` at `da29d5f`
(PR #23 lowered the L2 floor to 4 px, so even Low fit now draws impostors: 8 calls). "After" is
this branch with the Low lighting path.

| Preset | Zoom | Calls before | Calls after | Triangles before | Triangles after | Avg ms before | Avg ms after | p99 ms before | p99 ms after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low | fit | 8 | 8 | 38,432 | 38,432 | 79.8 | 182.6 | 116.7 | 1199.9 |
| Low | battle | 8 | 8 | 31,232 | 31,232 | 59.3 | 119.1 | 83.4 | 1049.9 |
| Low | theatre | 8 | 8 | 38,432 | 38,432 | 81.1 | 176.1 | 150.0 | 1050.0 |
| High | fit | 8 | 9 | 38,432 | 38,433 | 86.1 | 297.6 | 333.3 | 1283.3 |
| High | battle | 8 | 9 | 31,232 | 31,233 | 65.2 | 271.1 | 100.1 | 1166.6 |
| High | theatre | 8 | 9 | 38,432 | 38,433 | 90.7 | 277.8 | 133.0 | 1166.7 |

High has the post pass (+1 call, +1 triangle). Before the Low path existed, Low battle averaged
213 ms on the same software GL (full PBR on every preset); the Low chunk (wrap Lambert,
two-colour hemisphere ambient, one Blinn highlight, no cubemap) takes it to about 119 ms.

Software GL runs fragment shaders on the CPU, so the remaining rise is a warning about
per-fragment cost (haze, cloud shadows and tone mapping are in every fragment), not a device
measurement; p99 includes shader compilation stalls on the first frames. It must be measured on
the product owner's phone and desktop (`/bench?scene=clash&soldiers=10000&quality=low&zoom=battle`)
against the pinned baseline.
