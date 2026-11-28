# 07 Build plan

Fourteen milestones, M0 to M13. Each milestone is a list of tasks. **One task
is one pull request**, built by a Builder session and reviewed by a Reviewer
session, as described in [08-workflow.md](08-workflow.md). Tasks within a
milestone are done in order unless marked *(parallel ok)*.

A task is done when its acceptance criteria are met, the standing Definition
of Done in the workflow doc holds, and the Reviewer has approved.

## Overview

| | Milestone | Outcome | Gate |
| --- | --- | --- | --- |
| M0 | Scaffold | Empty app builds, tests and deploys | CI green |
| M1 | Render-scale spike | 10,000 animated placeholder soldiers on screen within budget | **perf gate** |
| A | Art track *(parallel)* | The high-fidelity look from art doc section 1, in render and UI only | look review, perf check |
| M2 | Simulation core | Deterministic worker sim driving the renderer | determinism, sim bench in CI |
| M3 | Map and navigation | Squads path and march in formation across real terrain | **perf gate** |
| M4 | Camera, input, orders | Select and order squads on desktop and touch | device check |
| M5 | Combat and fog | Two armies fight to a result; fog of war | **perf gate** |
| M6 | HUD and responsive UI | Full HUD in every layout | device check |
| M7 | Halden Compact | First complete faction with economy and production | playtest |
| M8 | AI and skirmish loop | **First playable**: menu to match to result against AI | playtest |
| M9 | Device hardening | PWA, foldables, saves, settings, quality governor | device check, **perf gate** |
| M10 | Skein | Second faction | playtest |
| M11 | Kilnborn | Third faction | playtest |
| M12 | Polish and release | Art, audio, tutorial, balance, release build | **perf gate**, release review |
| M13 | Multiplayer | Online 1v1 by lockstep (post-launch) | separate plan |

The art track (A) runs alongside M2 onwards with its own Builder. It touches
only `src/render/`, `src/ui/`, `src/bench/`, `e2e/` and docs, never
`src/sim/` or `src/data/`, so it does not collide with the simulation
milestones. A-T5 and A-T6 edit the unit renderer, which M2-T4 rewires to the
worker snapshot, so they land after M2-T4 merges (or rebase onto it).

Critical path: M0 → M1 → M2 → M3 → M5 → M7 → M8. M4 can start once M2 is
merged, and M6 once M4 is merged, in parallel with M5. M10 and M11 can run in
parallel after M8 if two Builders are available, because factions are
plug-ins that do not touch shared code.

If M1 or M3 misses its perf gate, stop and revise
[04-performance.md](04-performance.md) and the scale tiers with the product
owner before building further. That is the purpose of doing them first.

---

## M0 Scaffold

Goal: a repository any Builder can clone, run and ship from.

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M0-T1 | Vite + TypeScript strict project; folder layout from architecture doc section 3 with placeholder `index.ts` files; ESLint with import-boundary and sim-determinism rules; Prettier; `npm run dev/build/typecheck/lint/test` | Commands succeed; a deliberate boundary violation and a `Math.random` in `src/sim` each fail lint (covered by a lint fixture test); `docs/versions.md` lists pinned versions |
| M0-T2 | Vitest set up with one sim test; Playwright set up with one smoke test that loads the built app and finds the canvas; GitHub Actions workflow running typecheck, lint, unit, build, smoke, and a bundle-size check | CI passes on a PR; bundle-size check fails when the budget is artificially lowered |
| M0-T3 | Three.js canvas that fills the viewport and resizes, showing a lit ground plane; Preact overlay showing an FPS counter; deploy publishing `main` (GitHub Pages at the time; Vercel since 2026-11-28) | Deployed URL loads on a phone and a desktop; resize and rotation keep the canvas filling the screen without scrollbars |

## M1 Render-scale spike *(perf gate)*

Goal: prove the rendering approach at full scale before anything depends on
it. No simulation yet: soldiers are moved by a throwaway main-thread mover
that fills the same snapshot format the sim will later produce.

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M1-T1 | Orthographic camera per input doc section 5 with programmatic pan and zoom; heightmap terrain from a procedural test map with splat material | Camera stops clamp; terrain renders in 4 or fewer draw calls |
| M1-T2 | Snapshot format (`sim/snapshot.ts`) with encode and decode and tests; instanced unit renderer drawing N placeholder soldiers of 4 unit types from snapshots, one draw call per type, shader-side interpolation between two snapshots, height from heightmap texture, team colour | 10,000 soldiers render; instance buffers are written once per 100 ms snapshot, verified by a counter in the debug overlay |
| M1-T3 | Procedural placeholder meshes and clips; vertex animation texture bake at load; animated soldiers with per-instance animation state and phase | Idle, walk, attack and die clips play per instance with no CPU per-soldier work per frame |
| M1-T4 | Global LOD by zoom: L0, L1, L2 impostors (atlas rendered at load), L3 squad icons; per-squad culling against a padded view rectangle | LOD switches at the documented thresholds; triangle count at Battle zoom with 10,000 soldiers is within the mobile budget on Low |
| M1-T5 | `/bench` page with `march`, `clash` (visual only) and `pan` scenes, URL parameters, on-screen and JSON results; debug overlay with frame time, draw calls, triangles; quality presets Low/Medium/High and device-pixel-ratio cap | Playwright render-budget smoke test passes; JSON downloads |
| M1-T6 | Perf report: run `/bench` on available hardware, tune LOD thresholds and presets, write `docs/perf/M1.md` with results and any budget changes proposed | Report merged. **Gate:** product owner or tester attaches reference-device results meeting section 2 budgets for rendering |

## A Art track *(parallel; look review, perf check)*

Goal: replace the M1 "debug view" look with the high-fidelity target in art
doc section 1, on procedural art first and AI-generated models when
available, scaled by quality preset so phones stay within budget. Runs in parallel with M2 onwards; render, UI and bench
only. The reference mockup is `docs/art/look-target-hifi.html`.

Every task in this track:

- attaches before and after screenshots from `npm run shots` (added in A-T1)
  at Close, Battle, Theatre and Strategic zoom, Low and High, to the PR;
- reports `clash` bench numbers at 10,000 soldiers on Low and High against
  the numbers on `main` (draw calls, triangles, average and 99th percentile
  frame time), measured the same way in the same container, and says they
  are emulated;
- stays inside the budgets in art doc section 1.10;
- changes no sim state hash (the track never touches `src/sim/` or
  `src/data/`).

The frame-time baseline is the pinned pre-art deployment in
`docs/perf/M1.md` section 7, not the live production URL.

Order: A-T1 first. Then A-T2 → A-T4 → A-T7 (terrain line) and A-T3 → A-T5 →
A-T6 → A-T9 (lighting and units line; A-T5 and A-T6 after M2-T4). A-T8 needs
A-T1. A-T10 is *(parallel ok)* at any time. A-T11 needs A-T5. A-T12 is last.

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| A-T1 | Look foundation: physically based lighting for terrain and units (`MeshStandardMaterial`/`MeshPhysicalMaterial` extended with `onBeforeCompile` for heightmap, instancing and VAT, or an equivalent custom PBR shader), procedural sky baked to a PMREM environment map, sun and hemisphere lights from a light preset as data (`render/look/presets.ts`, *Golden afternoon*), ACES tone mapping and sRGB output everywhere, fog and haze; the Low path's shared lighting chunk; a deterministic `vista` bench scene (`time=` freezes animation) and `npm run shots` saving Close, Battle, Theatre and Strategic views on Low, Medium and High to `shots/` | Shots attached; all materials read their light from the preset (test); no per-frame allocation added; `clash` numbers on every preset reported |
| A-T2 | Terrain surface per art doc 1.4: five layers with macro variation and cliff strata, tiling detail normal and roughness maps generated in code (periodic, seamless), baked light texture (R sun visibility, G AO) in `render/terrain/lightBake.ts`, contour lines as a toggleable tactical overlay | Tests: a ridge shadows its lee side, a flat map is fully lit, AO is lower in a valley than on a peak, detail textures tile without seams; bake times at 1 m and 0.5 m texels reported; terrain 4 or fewer draw calls |
| A-T3 | Real-time sun shadows: one shadow map fitted to the visible ground when the view changes (4096 High, 2048 Medium, none Low), cast by terrain, props, standards and L0/L1 soldiers (VAT-aware depth material), soft PCF; Low and L2 keep blob shadows | Shadows line up with animated soldiers (shots at Close); no shadow acne or peter-panning in shots; shadow-map type checked against the pinned three.js version (0.187 has no `PCFSoftShadowMap`); on Medium, `clash` (`zoom=battle` and `fit`) and `pan` stay under 600 k triangles per frame including the shadow pass, applying the cut order in art doc 1.10 if not; cost on each preset reported |
| A-T4 | Map edge and water: plateau falloff with cliffs, cloud-sea plane, physically based water reflecting the environment with scrolling normals, depth tint, glint and shoreline band; `waterLevel` and edge settings as render options for M3-T1 maps | Strategic zoom shows an island in cloud with no gaps at any zoom; at most 2 extra draw calls |
| A-T5 | Soldier recipes v2 per art doc 1.6: high-detail procedural kit (capsules, lathed and displaced shapes) with per-vertex albedo, team mask and material class (cloth, metal, glaze, glow) carried through the VAT bake into one PBR unit shader; Compact, Skein and Kilnborn recipes at L0 and L1 in `src/render/units/` keyed by unit type; impostors baked from them with the same lighting; tint jitter; bench `factions=` parameter | Triangle budgets per art doc section 3 (extend the budget test); team mask covers at least 30% of the projected silhouette (test); still one draw call per unit type per LOD; silhouette shots per faction with team colour removed |
| A-T6 | Grounding and standards: blob shadows for Low and L2 (none under L3), squad standards with cloth sway casting shadows, placed from data the renderer computes per snapshot | At most 2 extra draw calls; buffers written only on snapshots; standards hide when the squad is culled |
| A-T7 | Decoration per art doc 1.5: deterministic scatter (render-only), instanced conifers, broadleaf trees and displaced rocks with two LODs and wind, written into the light bake; instanced grass field at Close and Battle with wind, density per preset, chunk culling | Same seed gives the same scatter (test); art doc 1.10 budgets hold at Theatre on Low and High, `clash` and `pan` on Low stay under 300 k triangles, and on Medium `clash` (`zoom=battle` and `fit`) and `pan` stay under 600 k including the shadow pass |
| A-T8 | Post per art doc 1.7: High chain (GTAO, bloom, output with grade, SMAA), Medium combined pass with light bloom, Low none; optional ink outline and tilt-shift behind flags, kept only under 0.5 ms each | Pass counts per preset as specified (test or debug counter); the High chain is loaded by dynamic `import()` and the entry bundle size is reported; shots on all three presets |
| A-T9 | Pooled instanced particle system in `render/fx` with per-preset budgets; ambient motes, march dust per moving squad, Skein spores, Kilnborn embers (emissive, bloom on High); API for M5-T5 | Pools never grow (test); one draw call per particle material; budgets hold in `clash` |
| A-T10 *(parallel ok)* | UI tone per art doc 1.9: `src/ui/theme.css` tokens, restyle of the FPS overlay and the `/bench` panel | All interactive elements at least 44 CSS px (Playwright check) |
| A-T11 | glTF unit import (core of M12-T1 pulled forward): load a `.glb`, decimate to the section 3 budgets, map material slots to the four material classes and the team mask, bake procedural or authored clips to the VAT, render impostors; manifest per unit type with the procedural recipe as fallback. Ready for AI-generated models (art doc 1.1a) | A sample CC0 or generated `.glb` renders at every LOD next to procedural units; loader is a dynamic `import()` and the entry bundle size is reported; licence recorded in `docs/asset-licences.md` |
| A-T12 | Look report `docs/perf/art.md`: shots at every zoom and preset, `clash` and `pan` numbers against the pinned baseline, bake times, a run list for the product owner's phone and desktop | Report merged. **Check:** product owner reviews the look on a phone and a desktop; frame-time limits in art doc 1.10 hold |

## M2 Simulation core

Goal: the real sim loop, deterministic, in a worker, replacing the throwaway
mover.

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M2-T1 | `sim/core`: fixed-point helpers, sine and atan tables, integer sqrt, seeded RNG, with tests | Tests cover range and known values; no forbidden globals |
| M2-T2 | World: SoA stores for soldiers, squads, structures, shells per architecture doc 4.2; create and destroy squad; dense soldier ranges with swap-remove; stable soldier uids from the FIFO ring; state hash | Property tests: create and destroy sequences keep ranges consistent and every live soldier keeps its uid across swap-removes; uids are unique among live soldiers; hash changes when any field changes |
| M2-T3 | Tick loop with system registry and fixed order; command queue with tick stamping and validation; replay recorder and player | A scripted command log replays to the same hash; commands for the wrong owner are rejected |
| M2-T4 | Worker entry and main-thread bridge: start match, send commands, receive snapshots and UI deltas with buffer pooling; renderer consumes worker snapshots, interpolating by uid (architecture doc 4.5); pause and speed control | `/bench?scene=march` now runs on the worker sim with a simple straight-line move system; main thread stays responsive when the worker is artificially slowed |
| M2-T5 | CI gates: determinism test (run twice, compare hashes; restore mid-way, compare), allocation test, Vitest sim bench with committed baseline; per-system profiler feeding the debug overlay | All three gates run in CI and fail when deliberately broken (shown in the PR) |

## M3 Map and navigation *(perf gate)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M3-T1 | Map format (JSON plus heightmap and feature mask), loader, validator script, two test maps (open field, choke points); nav grid with passability and cost | Validator rejects an unreachable start position; maps render with cover and impassable areas visibly distinct |
| M3-T2 | Spatial hash by counting sort; neighbour query API; tests and micro-bench | Rebuild for 10,000 soldiers under 1 ms on the CI runner baseline; no allocation |
| M3-T3 | Squad A* with clearance and hierarchical sectors; pooled path buffers; per-tick search budget and queue | Paths are valid and near-optimal on test maps; 200 simultaneous requests are spread across ticks within the tick budget |
| M3-T4 | Formations (line, column, wedge, blob, ring): slot assignment, facing, soldiers steering to slots with separation; squad arrival and re-forming | A squad ordered through a choke narrows and re-forms; soldiers never enter impassable cells; deterministic |
| M3-T5 | Flow fields with cache and reference counts; automatic use for 6 or more squads sharing a destination; group orders keep relative offsets and spread at the destination | 100 squads ordered to one point arrive without permanent jams or stacking |
| M3-T6 | `swarm` bench scene; nav debug views (grid, paths, flow field); perf report `docs/perf/M3.md` | **Gate:** sim tick budgets met at tier caps for `march` and `swarm` |

## M4 Camera, input and orders *(device check)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M4-T1 | Input architecture per input doc section 1: pointer adapters, gesture recognisers, Intent bus, last-pointer-type mode; unit tests driving recognisers with synthetic event streams | Tap, double-tap, long-press, drag, pinch and wheel each emit the right Intent; mouse and touch thresholds differ as specified |
| M4-T2 | Camera control from Intents: pan with inertia, pinch and wheel zoom about a focus, named zoom stops, keyboard and edge scroll | Playwright tests on desktop and phone profiles move the camera as expected |
| M4-T3 | Picking from snapshot (banner and footprint, enlarged on touch, overlap chooser); selection model with additive, area (box and lasso), similar; selection rings and banners rendered in WebGL | Selecting is correct at every zoom stop including Strategic; no raycasts against unit meshes |
| M4-T4 | Commands: move, attack-move, hold, retreat, face-drag with frontage, stance, formation, queueing; immediate local order feedback; order lines for selected squads | Each order type round-trips through the worker and is visible in a replay |
| M4-T5 | Desktop bindings file, control groups, remap storage; touch mode buttons (Select, Multi, Paint, Queue, zoom rocker) as minimal temporary HUD | Every action in input doc sections 2 and 3 works; **device check** list in PR for a real phone |

## M5 Combat and fog *(perf gate)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M5-T1 | Unit and weapon data schema and validation test; four neutral test units (melee, ranged, artillery, heavy) | Invalid data fails the test with a clear message |
| M5-T2 | Squad targeting: staggered acquisition through the spatial hash, stance behaviour, pursuit and leash | Squads engage, chase or hold according to stance; cost stays within the targeting share of the tick budget |
| M5-T3 | Damage resolution per design doc section 5: contact count, type versus armour, arcs, cover, high ground; soldier deaths and squad destruction; veterancy | Table-driven tests for every modifier; a flanked squad loses measurably faster |
| M5-T4 | Shells: delayed area damage with friendly fire; deploy and minimum range for artillery | Tests for timing, radius and friendly fire |
| M5-T5 | Fx events in snapshots feeding the A-T9 particle system; pooled tracers, impacts, death animations and fading corpses; hit flash; squad strength bars | `clash` scene reads clearly at Battle zoom; particle pools never grow |
| M5-T6 | Vision and fog: staggered coarse-grid visibility per player, cover blocking, high-ground bonus; fog texture in terrain shader; snapshot contains only visible enemies | Enemy soldiers in fog are absent from the snapshot (test); explored and visible states render distinctly |
| M5-T7 | Generic failure-state hook (state meter, modifiers, events) with a simple test implementation; `clash` bench on the real combat sim; perf report `docs/perf/M5.md` | **Gate:** all section 2 budgets met at tier caps for `clash` |

## M6 HUD and responsive UI *(device check)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M6-T1 | UI delta protocol and signal store; HUD shell with layout engine choosing among the layouts in input doc section 4 from size, pointer and segments; safe-area handling | Playwright screenshots for every profile in the test matrix; no element under an emulated hinge or notch |
| M6-T2 | Minimap: terrain, fog, squads, Wellsprings, camera rectangle, tap and drag to jump, alert pings | Renders from snapshot data at no more than 5 Hz; costs no extra WebGL passes per frame |
| M6-T3 | Selection panel, army bar with control-group cards, command panel grid with context buttons and hotkey labels | Every order is issuable from the HUD alone on touch |
| M6-T4 | Resource bar, alerts with jump-to, match clock, pause menu | Alerts are rate-limited and deduplicated |
| M6-T5 | Replace M4's temporary touch buttons with the final mode buttons; portrait tray layout; UI scale setting | **Device check** list in PR for phone landscape, phone portrait and a foldable or its emulation |

## M7 Halden Compact *(playtest)*

Goal: the first complete faction and, with it, the shared economy and
production framework and the faction plug-in contract.

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M7-T1 | Faction plug-in contract (architecture doc section 6); Wellsprings and Flux emission; Command Points and soldier cap; structures (placement, construction, destruction); Annihilation and Dominion win conditions | A stub faction registers without edits to core, nav or combat; win conditions tested |
| M7-T2 | Compact data: all units and structures from the factions doc as data, with placeholder mesh recipes | Data validation passes; every unit spawns in the sandbox |
| M7-T3 | Production: structure build queues, rally points, Sappers building structures and fieldworks (trench, stakes) | Build, queue, cancel and rally work from the HUD |
| M7-T4 | Supply: supply radius layer on the nav grid, connectivity to the Bastion, in-supply effects, ammunition reserve, reinforcement | Cutting a Depot from the chain removes supply downstream within one refresh; tests |
| M7-T5 | Convoys: automatic routing along the supply chain, Flux counted on delivery, halt command | Killing convoys reduces income by the expected amount in a scripted test |
| M7-T6 | Morale, rout and rally; battle-line adjacency bonus; formation doctrine effects (Line, Column, Square); Ensign attachment | Scripted tests: rear attack routs faster; adjacent lines resist; Square has no rear |
| M7-T7 | Abilities (Brace, Volley, Battery deploy); Compact faction panel in the HUD; supply overlay toggle | A mirror match is fully playable by two humans sharing a device in sandbox mode; **playtest** notes template filled in the PR |

## M8 AI and skirmish loop *(first playable)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M8-T1 | AI framework inside the sim: time-sliced strategic layer (expand, defend, attack, scout), influence map on a coarse grid, command issuing through the normal queue | AI adds no more than 10% to average tick time; deterministic |
| M8-T2 | Compact AI module: build order, supply expansion, army composition, formation use, convoy protection; three difficulty levels | Normal AI beats an idle player and loses to a scripted competent opening; no hidden bonuses on Normal |
| M8-T3 | Headless match runner (`npm run match -- --p1 compact --p2 compact --seed N`) printing result, duration and army-value curves | Runs a full AI-versus-AI match faster than real time in Node; used in CI as a long smoke test (one short match) |
| M8-T4 | Shell: main menu, skirmish setup, loading, result screen with statistics, rematch; one finished 1v1 map and one 2v2 map | A new player can go from URL to a finished match with no dev tools |
| M8-T5 | First-playable hardening: fix list from an internal playtest; replay save and playback from the menu | **Playtest:** product owner plays a full match on desktop and on a phone |

## M9 Device hardening *(device check, perf gate)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M9-T1 | Start-up probe choosing quality preset and scale tier; runtime governor per performance doc section 4; frame-rate cap setting | Governor steps down under forced load and recovers; tier never changes mid-match |
| M9-T2 | Settings screen and IndexedDB storage for everything in input doc section 6 | Settings persist across reloads |
| M9-T3 | PWA manifest, service worker with offline cache and update prompt, fullscreen and orientation handling, auto-pause on hidden | Installs on Android and iOS home screens; launches offline |
| M9-T4 | Foldable support: live fold and unfold handling, viewport-segment and posture layouts with feature detection and fallbacks | Layout tests pass with emulated segments; state survives fold and unfold |
| M9-T5 | Save and resume (replay plus fast-forward, checkpoints if needed); crash-safe autosave of the current match | Killing the tab mid-match and reopening offers resume, which reaches the same state hash |
| M9-T6 | Colour-blind palettes, UI scale, reduced motion, keyboard-navigable menus | Checked against input doc section 7. **Gate:** full-match perf results on reference devices in `docs/perf/M9.md` |

## M10 Skein *(playtest)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M10-T1 | Skein data and placeholder recipes; Rootmat layer: spread from Heartknots and Weavers, recession when unsupported, Biomass income and area-based cap; mat texture in terrain shader | Mat growth and recession are deterministic and cost within budget on the largest map |
| M10-T2 | Heartknot automatic spawning with brood-mix sliders; growing new Heartknots, Thornbeds and Deepwells on mat | No build queue exists; spawning respects Biomass and the soldier cap |
| M10-T3 | Currents and Beacons: paint command, flow-field routing, broods joining Currents, Gather, Assault and Guard modes, limit of 8 | A painted path on touch and on desktop produces the same command; broods follow it |
| M10-T4 | Wither and regeneration; no-rout, no-recall rules | Scripted tests for off-mat decay timing |
| M10-T5 | Merge and Unravel; Knot, Loom, Burrowers and Driftspore behaviours | Merged forms are directly orderable; Loom spawn-on-damage respects caps |
| M10-T6 | Skein faction panel (mix sliders, Currents list, merge buttons) and paint-mode UX on every layout | Fully playable with one thumb |
| M10-T7 | Skein AI module; Compact AI updated to respond to mat and Currents; headless Compact-versus-Skein runs | **Playtest**; both matchups complete without stalls in 20 headless seeds |

## M11 Kilnborn *(playtest)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M11-T1 | Kilnborn data and placeholder recipes; Foundry as mobile Anchor with deploy and pack states; Draw capacity and consumption; dimming by priority | Packing a Foundry dims constructs in priority order; tests |
| M11-T2 | Assembly at deployed Foundries; second and third Foundry rules | Time-only assembly limited by Draw |
| M11-T3 | Heat: gain and decay, Cold, Fired, Brittle and Quench tiers, Vent area attack and cooldown; glow driven by Heat in the unit shader | Table-driven tests for tier effects; Vent damage scales with Heat dumped |
| M11-T4 | Cores: drop, expiry, recovery by Glaziers and Foundries, discounted rebuild | Tests for recovery and expiry |
| M11-T5 | Abilities (Slam, Glaze, Crucible brace, Emberwake trail); Kilnborn faction panel with Draw readout and priorities | All abilities usable on touch |
| M11-T6 | Kilnborn AI module; other AIs updated to respond; headless runs for all six matchups | **Playtest**; all matchups complete in 20 headless seeds each |

## M12 Polish and release *(perf gate, release review)*

| Task | Deliverable | Acceptance |
| --- | --- | --- |
| M12-T1 | Asset pipeline per art doc section 3 (the glTF import and VAT bake already exist from A-T11) (`tools/bake-units`), manifest loader, KTX2 textures; placeholders remain the fallback | A sample `.glb` goes through the pipeline and renders at every LOD |
| M12-T2 | Art pass on all three factions (final models if supplied, otherwise polished procedural recipes building on the art track), terrain and decoration, extra light presets, grading | Silhouette test from art doc section 1 passes for each faction |
| M12-T3 | Effects pass and faction state visuals; particle budgets per tier | Budgets hold in `clash` |
| M12-T4 | Audio: mixer with scale-aware layers, faction palettes, music stems, volume settings | Voice caps hold; audio unlocks on first gesture on iOS and Android |
| M12-T5 | Tutorials: one guided scenario per faction, scripted through the command and alert systems | Completable on touch and desktop |
| M12-T6 | Balance pass using the headless runner: outcome-curve targets, win rates across 200 seeds per matchup within 45 to 55% for mirror-skill AI; data-only changes | Report in `docs/balance/v1.md` |
| M12-T7 | Three more maps (one per size), validated | Validator passes; each plays in headless runs |
| M12-T8 | Release hardening: error reporting to an on-screen dialog with replay export, loading progress, unsupported-browser message, licences page | No uncaught errors in a full match on each reference device |
| M12-T9 | *(optional)* WebGPU renderer evaluation behind a flag, with a written recommendation | Report only; no dependency on it |
| M12-T10 | Final perf report `docs/perf/release.md` | **Gate:** every budget in performance doc section 2 met; product owner release review |

## M13 Multiplayer (post-launch)

Scoped in its own plan when reached. Expected tasks: relay server and room
codes; lockstep command exchange with adaptive input delay; desync detection
from state hashes with automatic replay capture; reconnect by replay
fast-forward; lowest-common scale tier negotiation; lobby UI. Everything it
needs from the client (deterministic sim, command-only input, input delay,
state hash, replay) exists from M2.

---

## Task brief template

Every task handed to a Builder uses this form. The coordinator fills it from
the tables above.

```
Task: M5-T3 Damage resolution
Read first: CLAUDE.md, docs/01 section 5, docs/03 sections 4 and 7, docs/04 section 6
Depends on: M5-T1, M5-T2 (merged)
Deliverable: <copied from the table>
Acceptance: <copied from the table>
Out of scope: anything in later tasks; do not start M5-T4
Branch: m5-t3-damage-resolution
```
