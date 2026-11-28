# Art track look report (A-T12)

Status: **report in; the device checks are open.** Everything here was measured in a headless
Chromium with software GL (SwiftShader) in a cloud container. That is good for counts (draw
calls, triangles, which LOD ran) and for seeing the pictures. It says nothing about frame time
on a real GPU or phone, so no frame times from software GL appear below
([M1.md](M1.md) section 1 and docs/04 section 5 say why). The frame-time limits of art doc 1.10
can only be checked by the product owner's run list in section 6.

Images: [`art/a-t12/`](art/a-t12/), 1,280 px wide, made with `npm run shots -- --soldiers 3000
--factions kilnborn,skein` on the merged art track (Kilnborn and Skein armies).

## 1. What the track added

| Task | Look feature | PR |
| --- | --- | --- |
| A-T1 | PBR lighting from a preset, procedural sky and environment, ACES, fog | #25 |
| A-T2 | Five-layer terrain, detail maps, baked light texture (sun visibility, AO), contour overlay | #33 |
| A-T3 | Sun shadow map (Medium 2048, High 4096), blob shadows on Low | #36 |
| A-T4 | Plateau edge, cloud sea, water | #37 |
| A-T5 | Soldier recipes v2 (Compact, Skein, Kilnborn), impostors | #43 |
| A-T6 | Blob shadows and squad standards | #41 |
| A-T7 | Trees, rocks, grass with wind | #38 |
| A-T8 | Post: High chain (GTAO, bloom, grade, SMAA), Medium combined pass | #46 |
| A-T9 | Particles: motes, march dust, spores, embers | #45 |
| A-T10 | UI theme tokens | #48 |
| A-T11 | glTF unit import with manifest and recipe fallback | #49 |

## 2. Shots at every zoom and preset

| Zoom | Low | Medium | High |
| --- | --- | --- | --- |
| Close | ![](art/a-t12/close-low.jpg) | ![](art/a-t12/close-medium.jpg) | ![](art/a-t12/close-high.jpg) |
| Battle | ![](art/a-t12/battle-low.jpg) | ![](art/a-t12/battle-medium.jpg) | ![](art/a-t12/battle-high.jpg) |
| Theatre | ![](art/a-t12/theatre-low.jpg) | ![](art/a-t12/theatre-medium.jpg) | ![](art/a-t12/theatre-high.jpg) |
| Strategic | ![](art/a-t12/strategic-low.jpg) | ![](art/a-t12/strategic-medium.jpg) | ![](art/a-t12/strategic-high.jpg) |

The software-GL clock runs at 2 to 4 fps, so time-driven effects (march dust, motes, wind) are
under-represented in these shots.

## 3. Counts against the pinned baseline

Baseline: the M1 counts in [M1.md](M1.md) section 2 (10,000 soldiers, 1280x720), taken on the
renderer that [M1.md](M1.md) section 7 pins as the pre-art build (commit `da29d5f`). Current: this
run, 10,000 soldiers, 6 s measured. Draw calls and triangles are maxima over the measured
frames and include the shadow pass and, on Medium and High, no post triangles (post reports
its own overhead separately).

| Scene | Preset | Baseline calls / tris | Now calls / tris | Budget |
| --- | --- | --- | --- | --- |
| clash `battle` | Low | 8 / 31.2k | 13 / 47.0k | 300k |
| clash `battle` | Medium | 8 / 31.2k | 14 / 113.2k | 600k |
| clash `battle` | High | 8 / 31.2k | 15 / 205.0k | none |
| clash `fit` | Low | 5 / 18.6k | 14 / 73.8k | 300k |
| clash `fit` | Medium | 5 / 18.6k | 14 / 86.4k | 600k |
| clash `fit` | High | 8 / 38.4k | 14 / 96.1k | none |
| pan | Low | 8 / 100.0k | 15 / 141.1k | 300k |
| pan | Medium | 8 / 220.0k | 20 / 433.6k | 600k |
| pan | High | 8 / 220.0k | 19 / 347.7k | none |

All rows are inside the art doc 1.10 budgets (Low under 300k, Medium under 600k including the
shadow pass).

**Pan varies between runs.** The scripted pan sweeps across the map and software GL samples a
different part of the sweep each run, so the maximum moves a lot. Medium pan, 10,000 soldiers,
five runs of 6 to 20 s: 305k, 434k, 474k, 577k and 577k (maximum). The worst seen, 577k, is
about 4% under the 600k limit. That is little headroom: the cut order in art doc 1.10 is the
first lever if a later task raises it.

### Phone viewports (10,000 soldiers, 5 s measured, software GL)

Baseline is [M1.md](M1.md) section 2 for the same viewport. Calls and triangles are maxima.
Phone high-quality rows were not re-run: High is a desktop preset.

| Viewport | Scene | Preset | Baseline calls / tris | Now calls / tris | Budget |
| --- | --- | --- | --- | --- | --- |
| 844x390 | clash `battle` | Low | 8 / 29.6k | 13 / 43.7k | 300k |
| 844x390 | clash `battle` | Medium | 8 / 29.6k | 14 / 109.8k | 600k |
| 844x390 | pan | Low | 8 / 27.2k | 15 / 71.6k | 300k |
| 844x390 | pan | Medium | 8 / 42.4k | 19 / 304.0k | 600k |
| 390x844 | clash `battle` | Low | 5 / 18.6k | 15 / 50.7k | 300k |
| 390x844 | clash `battle` | Medium | 5 / 18.6k | 16 / 153.9k | 600k |
| 390x844 | pan | Low | 8 / 31.6k | 15 / 60.4k | 300k |
| 390x844 | pan | Medium | 8 / 31.6k | 16 / 178.9k | 600k |

The 390x844 `battle` baselines in M1 (5 calls, 18.6k, L3 icons) predate #23; the pinned
pre-art build (`da29d5f`) draws impostors there, so its true baseline is higher than the cell
shows. Low has no shadow map, so the 2 m light bake is its only cast shadow; a Low Close pair
with trees in frame was not captured (see [a-t13](art/a-t13/README.md)) and is on the device run list.

Clash at 2,000 soldiers for comparison: Medium `battle` 91k, `fit` 53k; Low `battle` 25k, `fit`
40k.

## 4. Bundle and load

| Item | Size or time |
| --- | --- |
| Entry bundle, gzipped | about 212 KB of 250 KB (the glTF importer adds about 14 KB of three classes) |
| High post chain chunk (lazy) | about 50 KB gz |
| glTF importer chunk (lazy, only when a manifest lists a model) | about 32 KB gz |
| Light bake at load (`stage.info().lightBakeMs`), software GL on a cloud CPU | before: Low 1.14 s, Medium 1.17 s, High 1.22 s; after (2 m texels): about 0.32 to 0.34 s on every preset |

**Bake cost.** Art doc 1.10 asks for under 300 ms on the mobile reference (for a Medium map,
off the critical path where possible). The bake is JavaScript on the main thread before the first
frame. It now runs at 2 m texels (the terrain and canopy source data is 2 m), a quarter of the
work; the decision is in [decisions.md](../decisions.md). On the cloud container it dropped from
about 1.15 s to about 0.33 s, which is still on the critical path and a little over 300 ms here.
A phone may be faster or slower and nobody has measured it. If a phone is still over, move the
bake into a worker or bake at build time (M12-T1).

## 5. Known gaps

- Real-device cost of High, the particles, the shadow map and the post chain is unmeasured.
- Some squads start under tree canopy on the live map, which hides them and their dust.
- Impostors lose the per-soldier tint jitter.
- Imported models ignore textures (colour only); no real AI-generated model is in yet.
- The light bake still runs on the main thread, before the first frame (above).
- Bloom on the embers and High's AO were seen only on software GL.

## 6. Run list for the product owner

Do each on the phone and then on the desktop, with the hosted build
(https://hostfall.vercel.app, or the PR preview).

1. Open `/` with no parameters. Note the quality preset the page picks (the FPS overlay shows it)
   and whether the first frame appears quickly. Write down the load time.
2. Zoom through Close, Battle, Theatre and Strategic. Look for shimmering shadows, popping trees,
   soldiers that float or sink, and the cloud-sea edge at Strategic.
3. Open the pinned pre-art build ([M1.md](M1.md) section 7) and the art build, on the same device
   in the same orientation and session, and run each URL below on both. Open `/bench/?scene=pan&soldiers=10000&quality=low` (phone), then `quality=medium`, then
   `quality=high` (desktop). Press Start. Send the result panel (frame times and counts) for each, pinned and art.
4. Open `/bench/?scene=clash&zoom=battle&soldiers=10000&quality=medium` and send the result.
5. On the phone, try Medium and High with `/?quality=medium` and `/?quality=high` and say whether
   either stutters when you pan.
6. Try `/?models=sample` and check that the blue army's rifle soldiers swap to the sample model.

**Limits to check against** (art doc 1.10): frame time at Battle zoom must not rise by more than
2 ms on Low and 5 ms on Medium over the pinned M1 baseline on the same device. High is judged
against the desktop budget in [M1.md](M1.md) section 7.

**Check: product owner reviews the look on a phone and a desktop.** This is the gate for the
art track and cannot be done from a cloud container.
