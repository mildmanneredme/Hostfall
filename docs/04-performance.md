# 04 Performance

Performance is a feature with acceptance criteria, measured from the first
milestone that draws anything (M1) and gated in CI from M2.

## 1. Reference devices

Budgets are stated against device classes. The product owner should confirm
or replace the concrete devices used for sign-off (see
[09-open-decisions.md](09-open-decisions.md)).

| Class | Representative hardware | Scale tier |
| --- | --- | --- |
| Desktop reference | Laptop with integrated graphics from about 2021, 1080p | War, 10,000 soldiers |
| Mobile reference | Mid-range Android phone from about 2022, or iPhone 12 | Battle, 5,000 soldiers |
| Mobile floor | Budget Android phone from about 2020 | Skirmish, 2,500 soldiers |
| Foldable | Current book-style foldable, inner display | Battle, 5,000 soldiers |

## 2. Budgets

| Metric | Desktop reference | Mobile reference | Mobile floor |
| --- | --- | --- | --- |
| Frame rate at tier cap, typical view | 60 fps | 30 fps locked, 60 where the device sustains it | 30 fps |
| 99th percentile frame time | 25 ms | 45 ms | 50 ms |
| Sim tick, average at tier cap | 12 ms | 25 ms | 25 ms |
| Sim tick, worst case | 30 ms | 60 ms | 60 ms |
| Draw calls per frame | 200 | 100 | 80 |
| Triangles per frame | 2.0 M | 600 k | 300 k |
| Main-thread script per frame (excluding GPU) | 4 ms | 8 ms | 8 ms |
| Allocation in steady state | none in tick or frame loops | same | same |
| JS heap plus typed arrays | 400 MB | 250 MB | 200 MB |
| Download to first interactive (gzipped) | 6 MB | 6 MB | 6 MB |
| Time to main menu on warm cache | 2 s | 4 s | 6 s |
| Input to visual response (selection ring) | under 50 ms | under 80 ms | under 100 ms |

"Typical view" means the default zoom level centred on the largest
engagement in the standard benchmark battle.

A sim tick may exceed 100 ms without breaking the game (the sim slows down
rather than skipping), but the worst-case budget is what keeps motion smooth.

## 3. Where the time goes and how each cost is contained

### Simulation

| Cost | Containment |
| --- | --- |
| Per-soldier movement and separation | Flat typed arrays; spatial hash by counting sort; soldiers only steer to formation slots; separation checks capped at 6 neighbours |
| Pathfinding | Per squad, not per soldier; hierarchical A*; shared flow fields; a per-tick search budget with a queue |
| Targeting | Per squad; staggered so one fifth of squads retarget each tick; candidate search through the spatial hash at squad level |
| Damage | Per squad pair; distributed to soldiers by index, no per-soldier target search |
| Vision and fog | Coarse grid (4 m cells), one quarter refreshed per tick, per squad not per soldier |
| Projectiles | Not simulated, except a small capped pool of shells |
| Garbage collection | Zero allocation in the tick: pooled buffers, preallocated scratch arrays, no closures in hot loops |
| Snapshot | Single pass writing into a pooled transferable buffer; only visible soldiers |

### Rendering

| Cost | Containment |
| --- | --- |
| Draw calls | One per unit type per LOD; terrain in a few chunks; all overlays and effects instanced. Expect under 60 calls in a typical battle |
| Vertex work | Global LOD from zoom. L0 only when zoomed in (few soldiers on screen); L2 impostors at default battle zoom on mobile |
| Animation | Vertex animation textures, no CPU skinning, no skeleton updates |
| Buffer uploads | Instance buffers uploaded at 10 Hz with shader-side interpolation; sub-range updates per unit type |
| Overdraw and fill | Capped device pixel ratio (2.0 desktop, 1.5 mobile, 1.0 floor) with dynamic resolution scaling; opaque units; alpha-tested impostors; particles budgeted per tier |
| Shadows | High and Medium: one sun shadow map (4096 and 2048) fitted to the visible ground, cast by terrain, props and L0/L1 soldiers only. Low: no shadow map; static shadows baked into a light texture at load, soldiers get directional blob shadows (one instanced draw call), as do L2 impostors on every tier (art doc 1.3, 1.4, 1.6) |
| Post-processing | None on low; a single combined pass with light bloom on medium; on high (desktop) GTAO, a bloom chain, output grade and SMAA (art doc 1.7). No bloom chain or GTAO on mobile presets |
| Textures | One atlas per faction for units; compressed textures (KTX2/Basis) introduced in M12 |
| UI | DOM HUD updates only from UI deltas at 10 Hz or less, batched through signals; no layout reads in the frame loop; banners and health bars are in WebGL, not DOM |

### LOD thresholds (tuned in M1)

| LOD | Soldier height on screen | Geometry | Animation |
| --- | --- | --- | --- |
| L0 | over 48 px | Full mesh, 300 to 800 triangles | VAT, full frame rate |
| L1 | 20 to 48 px | Reduced mesh, 60 to 150 triangles | VAT, half frame rate |
| L2 | 4 to 20 px | Impostor quad from a pre-rendered 8-direction atlas | 4-frame sprite cycle |
| L3 | under 4 px | Not drawn; squad shown as icon and strength bar | none |

On the mobile floor tier L0 is disabled and L1 starts at 32 px.

## 4. Quality tiers and the governor

- Three quality presets: Low, Medium, High. Each fixes pixel-ratio cap, LOD
  thresholds, shadow mode, particle budget, post-processing and decoration
  density.
- **Start-up probe:** on first launch, run a 2 second hidden benchmark
  (render 3,000 instanced L1 soldiers) and pick a preset and a scale tier.
  Store the result. Show both in Settings with manual override.
- **Runtime governor:** track a rolling average of frame time. If it exceeds
  the target for 2 seconds, step down in this order: dynamic resolution (to a
  floor of 0.6 of the cap), particle budget, shadow mode, LOD thresholds.
  Step back up after 10 seconds of headroom. Never change the scale tier
  mid-match.
- **Thermal behaviour on phones:** default to a 30 fps cap on mobile with a
  "60 fps" toggle, because sustained 60 fps throttles most phones within
  minutes.
- Pause rendering and the sim when the page is hidden.

## 5. Measurement

### The benchmark page

`/bench` (built in M1, extended in later milestones) runs scripted scenes
selected by URL parameters, for example
`/bench?scene=clash&soldiers=10000&quality=medium&seconds=30`. It reports, on
screen and as downloadable JSON: average and 99th percentile frame time,
average and worst sim tick, per-system sim breakdown, draw calls, triangles,
heap size.

Standard scenes:

| Scene | What it stresses |
| --- | --- |
| `march` | N soldiers in squads crossing the map: movement, pathing, rendering |
| `clash` | Two armies meeting in the centre: targeting, damage, effects, deaths |
| `swarm` | 60-soldier broods on flow fields into a choke point: separation worst case |
| `pan` | Scripted camera sweep and zoom across a static battle: culling, LOD, upload |

### The nav debug page

`/nav/?map=choke-points&scene=swarm&soldiers=3000` (developer tool, runs the sim on the main
thread) draws the nav layer top-down: grid cell classes, cells too narrow for a squad
(`clearance`), each squad's remaining path waypoints, flow-field arrows for fields in use, and
the squads. Layers toggle with buttons; `pause` freezes it.

### Automated gates

- **Sim benchmark in CI** (from M2): `npm run bench` runs the `stress`
  scenario (march plus casualties, reinforcements and commands, on the real
  movement systems since M3; `clash` joins when combat exists) headless at
  10,000 soldiers for 300 ticks. `march` and `swarm` at 10,000 soldiers each
  also run for 700 ticks and must average under the 12 ms ceiling with a p99
  under 30 ms. The time is divided by a fixed calibration loop, so the machine
  mostly cancels out. In CI (`scripts/bench-ab.mjs`) the base commit's
  benchmark is timed first, on the same runner, with the head's benchmark
  file. Each side runs three times in separate processes and the median ratio
  is used (one process varies by about 15%). The PR fails if the head's median is more than **20%** above the base's
  or the ratio is more than 35% above the committed baseline (so a run of PRs that each add
  about 14% cannot all pass) or the mean tick exceeds the 12 ms ceiling. This is machine independent
  because both runs share the CPU: the committed ratio was not (GitHub
  runners of different CPU types gave 4.1 to 4.2 on most runs and 5.1 to 5.2
  on others, because calibration is ALU bound and the stress run is memory
  bound). When the base cannot be timed (no `BASE_SHA`, a push to main, a
  local run, or the base lacks an API the benchmark needs) the gate falls
  back to the committed ratio in `bench/baseline.json` with its 35%
  tolerance. Vitest 5 has no `bench` function, so the benchmark is an
  ordinary test under `vitest.bench.config.ts`. The committed baseline is
  updated only in a PR that says why. A deliberately broken system still
  fails clearly (an 8x extra loop gave 6.5 against 4.1).
- **Allocation check** (from M2): `tests/sim-gates.test.ts` runs 200
  stress ticks at 10,000 soldiers and asserts heap growth under 1 MB with
  garbage collection forced before and after.
- **Determinism check** (from M2): the same file runs a 3,000-tick stress
  battle twice and compares the state hash every 50 ticks, restores a
  `structuredClone` of the world and command queue at tick 1,500 and checks
  the second half reaches the same hashes, and checks that profiling changes
  nothing. See architecture doc 4.1.
- **Render budget smoke** (from M1): Playwright loads `/bench?scene=clash`
  headless and asserts draw calls and triangle counts are within budget.
  Headless frame times are not trusted and are not gated.
- **Bundle size** (from M0): CI fails if the gzipped entry bundle (the
  `index.html` module script plus its modulepreloads) grows past **250 KB**.
  The number lives in `bundle-budget.json` and is changed only by a docs PR
  recorded in `docs/decisions.md`. The 6 MB first-interactive download above
  covers everything else (assets, workers, textures).

### Manual gates

Milestones marked **perf gate** in the build plan require a `/bench` JSON
from the desktop reference and the mobile reference, attached to the
milestone's final PR. The product owner or a tester runs these on real
hardware; a Builder cannot produce them from a cloud container and must say
so in the PR rather than substituting emulated numbers.

## 6. Rules of thumb for Builders

1. Measure before and after. A performance claim in a PR needs a number from
   `/bench` or the Vitest bench.
2. Per-soldier work must be O(1) with a small constant, touching only typed
   arrays. Anything that looks at other entities goes through the spatial
   hash and belongs at squad level if at all possible.
3. Nothing per-soldier on the main thread except writing instance attributes
   in bulk (`set` on a typed array view of the snapshot).
4. If a feature needs per-frame work proportional to soldier count on the
   CPU, move it into a shader or to tick rate.
5. Stagger everything that does not need to happen every tick.
6. When a budget cannot be met, stop and raise it in the PR. Do not quietly
   lower the soldier count in the benchmark.
