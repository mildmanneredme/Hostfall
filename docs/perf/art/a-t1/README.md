# A-T1 look foundation: shots and numbers

All emulated: headless Chromium on software GL (SwiftShader) in a cloud container, 1280 by 720,
pixel ratio 1, `npm run shots` (`scene=vista`, frozen at `time=5`). Real-device results are not
available from a container. "Before" is this branch just before the look change (same vista scene,
M1 materials); "after" is the A-T1 commit.

`clash`, 10,000 soldiers, 3 s measured after 1 s warm-up (`/tmp` bench script, software GL, so the
frame times only show relative fragment cost, not device speed):

| Preset | Zoom | Calls before | Calls after | Triangles before | Triangles after | Avg ms before | Avg ms after | p99 ms before | p99 ms after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low | fit | 5 | 5 | 18,632 | 18,632 | 43.3 | 208.3 | 66.7 | 1166.5 |
| Low | battle | 8 | 8 | 31,232 | 31,232 | 57.5 | 213.2 | 116.7 | 1216.6 |
| Low | theatre | 8 | 8 | 38,432 | 38,432 | 77.1 | 321.8 | 133.3 | 1333.3 |
| High | fit | 8 | 9 | 38,432 | 38,433 | 80.3 | 303.6 | 83.4 | 1216.6 |
| High | battle | 8 | 9 | 31,232 | 31,233 | 62.2 | 226.8 | 116.6 | 1133.4 |
| High | theatre | 8 | 9 | 38,432 | 38,433 | 84.7 | 291.7 | 100.0 | 1200.0 |

"Before" numbers are main at `63076b0`; the post pass (+1 call on High, from the earlier
infrastructure commit) is included in "after" for High.

Software GL runs fragment shaders on the CPU, so the 3 to 4 times rise in frame time here is a
warning about per-fragment cost (terrain and unit PBR with two environment lookups), not a device
measurement. It must be re-measured on the product owner's phone and desktop with
`/bench?scene=clash&soldiers=10000&quality=...&zoom=battle` against the pinned baseline.
