# 03 Technical architecture

## 1. Stack

| Concern | Choice | Reason |
| --- | --- | --- |
| Language | TypeScript, `strict` | Large codebase built task by task by different sessions; types are the contract |
| Build | Vite | Fast, first-class Web Worker bundling, static output |
| Rendering | three.js, `WebGLRenderer` on WebGL2 | Widest phone coverage. See note on WebGPU below |
| UI | DOM overlay with Preact and signals | HUD needs responsive layout, accessibility and text; DOM does that best and stays off the WebGL budget |
| Simulation | Own code, in a dedicated Web Worker | Keeps the main thread free for input and rendering |
| Tests | Vitest (unit, determinism, sim benchmarks), Playwright (smoke, input, layout) | Sim is pure TS and runs in Node |
| Lint/format | ESLint with import-boundary rules, Prettier | Enforces the module boundaries below |
| CI | GitHub Actions: typecheck, lint, unit tests, sim benchmark gate, build, Playwright smoke | Every PR |
| Hosting | Static site on Vercel (`vercel.json`) | No server needed until multiplayer |
| Persistence | IndexedDB (settings, replays, saves) | Works offline |

Pin exact dependency versions in M0 using the latest stable releases at that
time, and record them in `docs/versions.md`. **Check the pinned three.js
version's documentation and migration guide before using any API; do not rely
on memory of three.js APIs, which change between releases.**

**WebGPU.** The baseline is WebGL2 because it is what every target phone
runs. All shader code is kept behind a small material layer
(`render/materials/`) so that a WebGPU path can be evaluated later (task
M12-T9) without touching the rest of the renderer. Nothing in the first
release may require WebGPU.

**No SharedArrayBuffer requirement.** The design below uses transferable
buffers so that the game works without cross-origin isolation headers, which
static hosts do not all support.

## 2. Process model

```
 Main thread                                   Sim worker
 ───────────                                   ──────────
 input  ──► intents ──► commands ─────────────► command queue (stamped with tick)
                                                    │
 UI (Preact) ◄── ui state ◄── bridge ◄──────────────┤  fixed tick, 10 Hz
                                                    │  systems run in fixed order
 renderer ◄── snapshot N-1, N (transferables) ◄─────┘
   interpolates between the two most recent snapshots every frame
```

- The **sim worker** owns all game state and is the only writer.
- The **main thread** never reads sim state directly. It receives two message
  kinds per tick: a *render snapshot* (binary) and a *UI delta* (small JSON:
  resources, selection details, alerts).
- The main thread sends *commands* only. A command is a plain object
  `{ tick, playerId, type, squadIds, payload }`. Commands are executed at
  `currentTick + 2` (the input delay), which is the hook lockstep multiplayer
  and replays need.
- The renderer draws at display refresh rate, interpolating between the last
  two snapshots.

## 3. Repository layout

```
src/
  sim/                 Pure simulation. No DOM, no three.js, no floats in state.
    core/              fixed-point math, rng, world, component stores, tick loop, state hash
    nav/               nav grid, pathfinding, flow fields, formations, spatial hash, steering
    combat/            targeting, damage, shells, vision and fog
    economy/           wellsprings, command points, shared production helpers
    factions/
      compact/         supply, convoys, morale, fieldworks
      skein/           rootmat, spawning, currents, merge, wither
      kilnborn/        draw, heat, cores, foundry
    ai/                strategic layer and per-faction modules
    commands.ts        command types and validation
    snapshot.ts        render snapshot and UI delta encoding
    host.ts            SimHost: owns the sim, tick scheduling and the snapshot pool
    protocol.ts        messages between main thread and worker
  render/              three.js scene. Reads snapshots only.
    units/             instanced unit renderer, LOD, animation textures
    terrain/           heightmap mesh, splat material, fog overlay, rootmat overlay
    fx/                pooled projectiles, particles, decals, banners, selection rings
    materials/         all shader code lives here
    camera.ts
  input/               pointer and keyboard to intents; gesture recognisers
  ui/                  Preact HUD, menus, layout
  app/                 bootstrap, worker entry (simWorker.ts: message loop only), worker bridge, settings, quality governor, storage
  data/                unit, faction and map definitions (typed data, no logic)
  bench/               benchmark scenes and the /bench page
tests/                 cross-module tests; unit tests sit beside their source
docs/
```

### Import boundaries (enforced by ESLint)

- `sim/**` imports only from `sim/**` and `data/**`. Never `three`, never DOM
  types, never `render`, `ui`, `input` or `app`.
- `render/**`, `input/**` and `ui/**` never import from `sim/**` except the
  contracts in `sim/commands.ts` and `sim/snapshot.ts`. These two files hold
  types, constants and the dependency-free encode and decode of the binary
  formats; they import nothing, so nothing else of the sim reaches the main
  thread through them.
- `data/**` imports nothing but types.
- `app/**` may import anything; it is the only wiring layer.

## 4. Simulation

### 4.1 Determinism (non-negotiable)

Given the same map, seed and command log, the sim must produce bit-identical
state on every device. This gives us replays, reproducible bug reports,
headless balance runs and, later, lockstep multiplayer with tiny bandwidth.

Rules for all code under `src/sim/`:

- All state is integers in typed arrays. Positions are `Int32` in units of
  1/256 m. Angles are `Uint16` "brads" (65,536 per turn).
- Arithmetic uses integer-valued numbers only. Divide with `Math.trunc(a / b)`
  or `(a / b) | 0`. Keep intermediates below 2^53.
- Forbidden: `Math.random`, `Date.now`, `performance.now` (except inside the
  profiler wrapper, which never affects state), `Math.sin/cos/tan/atan2/pow/
  exp/log`. Use `core/fixed.ts`: sine table, integer `isqrt`, `atan2` by
  table.
- Randomness comes only from `core/rng.ts` (a seeded 32-bit generator held in
  sim state).
- Iteration order must be defined: iterate by ascending entity id. Never
  iterate a `Map` or `Set` whose insertion order depends on timing; never
  depend on object key order.
- No async inside a tick.
- `core/hash.ts` computes a 32-bit hash of all state. The worker reports it
  every 50 ticks. A determinism test in CI runs a scripted 3,000-tick battle
  twice, and once more with snapshots restored mid-way, and compares hashes.

ESLint bans the forbidden globals in `src/sim/**` (`no-restricted-globals`,
`no-restricted-properties`).

### 4.2 Data layout

Data-oriented structure-of-arrays, sized once at match start. No per-entity
objects, no allocation during a tick.

```
Soldiers (capacity 16,384)          Squads (capacity 1,024)
  uid             Uint16Array         centreX, centreZ   Int32Array
  posX, posZ      Int32Array          facing             Uint16Array
  velX, velZ      Int16Array          unitType           Uint16Array
  heading         Uint16Array         owner              Uint8Array
  hp              Int16Array          formation, stance  Uint8Array
  squad           Uint16Array         firstSoldier,count Uint16Array (dense ranges)
  slot            Uint8Array          order queue        fixed-size ring per squad
  animState       Uint8Array          target             Uint16Array
  flags           Uint8Array          stateMeter         Int16Array (morale/wither/heat)
  freeUids        Uint16Array (FIFO)  path handle        Uint16Array
Structures (capacity 512), Shells (capacity 256), Wellsprings (capacity 32)
```

Soldiers of a squad occupy a contiguous index range; dead soldiers are
swapped to the end of the range. Squad ids are stable for a match and are
what commands and the UI refer to.

A soldier's **index** changes whenever swap-remove moves it, so every soldier
also carries a **uid** that never changes while it lives. Uids come from a
FIFO ring (`freeUids`) holding all 16,384 values at match start: spawning
takes from the head, death returns to the tail, so a freed uid is reused as
late as possible. The uid is only for the renderer and debugging: gameplay
never looks soldiers up by uid, and commands never name soldiers. The ring is
part of world state and of the state hash.

### 4.3 Tick

10 ticks per second. Systems run in this fixed order every tick:

1. Apply commands due this tick
2. AI (time-sliced: one AI player's strategic step per tick at most)
3. Faction economy systems (supply, rootmat, draw)
4. Production and spawning
5. Squad orders and state machines
6. Pathfinding requests (budgeted: at most N path searches per tick, rest queue)
7. Squad movement, then soldier formation-following and separation
8. Targeting (staggered: each squad retargets every 5th tick, offset by id)
9. Damage resolution, shells, deaths
10. Faction state systems (morale, wither, heat)
11. Vision and fog (staggered: one quarter of the grid per tick)
12. Win-condition checks
13. Write snapshot and UI delta

A system is a function `(world: World, tick: number) => void` registered in
`core/tick.ts`. Faction systems are registered only if that faction is in the
match.

### 4.4 Navigation

- **Nav grid:** 2 m cells (192 by 192 up to 384 by 384). Each cell holds
  passability class and cost. Faction layers (Rootmat, supply coverage) are
  parallel `Uint8Array`s on the same grid.
- **Squad pathfinding:** A* on the grid with clearance for squad width,
  hierarchical (coarse 16 by 16 sectors, then fine within sector) so long
  paths are cheap. Paths are stored as waypoint lists in a pooled buffer.
- **Flow fields:** when 6 or more squads share a destination, and always for
  Skein Currents, compute one flow field for the destination and let every
  squad sample it. Fields are cached by destination cell and reference
  counted.
- **Formations:** a squad's soldiers are assigned slots in the formation
  rectangle oriented by facing. Soldiers steer to their slot with a capped
  speed and simple separation against neighbours found in the spatial hash.
  Soldiers never pathfind individually.
- **Spatial hash:** uniform grid, 4 m cells, rebuilt every tick with a
  counting sort into a flat index array (no allocation).
- **Squad-squad avoidance:** squads treat other friendly squads as soft
  obstacles when choosing slot positions at the destination, so a group order
  spreads out instead of stacking.

### 4.5 Snapshots

Each tick the worker fills a pooled `ArrayBuffer` and transfers it:

```
header:   tick, soldierCount, squadCount, structureCount, shellEvents, fxEvents
soldiers: per soldier, 20 bytes
            x: Float32, z: Float32        (metres, converted from fixed point)
            heading: Uint16
            unitType: Uint16
            squadId: Uint16
            animState: Uint8, animSeed: Uint8
            owner: Uint8, flags: Uint8    (flags: fresh, selected-squad, hit flash, dim, brittle...)
            uid: Uint16                   (stable soldier id, see 4.2)
squads:   per squad, 24 bytes: centre, facing, strength, stateMeter, flags, banner anchor
structures, fx events (shots fired, deaths, shell impacts) for effects and audio
fog:      sent only when changed, as a separate transferable Uint8Array
```

Soldiers are written **sorted by unit type**, so the renderer can upload
contiguous ranges straight into per-type instance buffers. The main thread
returns used buffers to the worker for reuse (a pool of 3).

Only soldiers that the local player can currently see are written. This keeps
fog honest and reduces work.

**Interpolation identity.** Because of fog and swap-remove, a soldier's
position in the snapshot says nothing about where it was in the previous one.
The renderer pairs the two snapshots by **uid**, never by index. It keeps
per-uid tables, all sized 16,384 and allocated once: `prevX`, `prevZ`,
`prevHeading` (Float32Array); `animState` (Uint8Array) and `animStart`
(Float32Array, the time the current clip started), so a swap-remove never
restarts or mis-times a clip; and `seenIn` (Uint32Array) holding **tick + 1**
of the last applied snapshot that contained the uid, with 0 meaning never
seen. For each soldier in a new snapshot it interpolates from the stored
values only if `seenIn[uid]` equals the previously applied snapshot's tick
+ 1 and the `fresh` flag is clear; otherwise it snaps (previous equals
current) and restarts the clip. `fresh` is **bit 0** of the soldier `flags`
byte. The sim sets `fresh` in the first snapshot after a soldier
spawns, which covers a uid freed and reused between two consecutive
snapshots. A soldier that dies, or enters or leaves view, affects only
itself.

## 5. Rendering

Details and budgets are in [04-performance.md](04-performance.md). The shape:

- **Camera.** Orthographic, fixed yaw, pitch about 55 degrees from horizontal,
  no rotation. Zoom is the only free parameter besides pan. Because the
  projection is orthographic, every soldier on screen is the same pixel size,
  so **level of detail is chosen once per frame from zoom, not per object.**
- **Units.** One instanced draw per (unit type, LOD). Per-instance attributes
  hold previous position (looked up by soldier uid, see 4.5), current
  position, previous and current heading,
  animation state and team colour index. The vertex shader interpolates
  between previous and current using one uniform `alpha`, so **instance
  buffers are uploaded once per sim tick (10 Hz), not once per frame.**
  Height is sampled from the terrain heightmap texture in the vertex shader.
- **Animation.** Vertex animation textures: each unit type's clips are baked
  into a texture of positions per vertex per frame. The vertex shader picks
  the frame from animation state and time. No skeletons at runtime.
- **LOD tiers** (global, by zoom): L0 full mesh, L1 reduced mesh with no
  animation blending, L2 camera-facing impostor quad, L3 strategic view where
  soldiers are not drawn at all and each squad is an icon with a strength
  bar.
- **Culling.** Per squad on the CPU against a padded camera rectangle, done
  when a snapshot arrives or when the camera leaves the padded rectangle.
- **Terrain.** One chunked heightmap mesh, one splat material. Fog of war and
  Rootmat are low-resolution textures blended in the terrain shader, so they
  cost no extra draw calls.
- **Shadows.** Blob shadows drawn in the terrain shader from a low-resolution
  "occupancy" texture on low and medium quality; one real shadow map for
  structures and Massive units on high quality.
- **Effects.** Fixed-size pools of instanced quads for tracers, impacts,
  smoke, fire and decals, driven by snapshot fx events.
- **Overlays.** Squad banners, selection rings, order lines and health bars
  are instanced quads in the scene, not DOM nodes.
- **Picking.** No GPU picking and no raycasts against unit meshes. A pointer
  position is unprojected to the ground plane and tested against squad
  banners and footprints from the latest snapshot.

## 6. Faction plug-in contract

The shared core knows nothing about any specific faction. A faction is:

```ts
interface FactionModule {
  id: FactionId;
  data: FactionData;                 // units, structures, costs: from src/data
  systems: SimSystem[];              // economy, production, failure-state
  commands: CommandHandler[];        // faction-only commands (paint current, vent, deploy...)
  initPlayer(world, playerId, startCell): void;
  isDefeated(world, playerId): boolean;
  ai: FactionAiModule;
  snapshotExtras?(world, writer): void;   // e.g. rootmat texture, supply overlay
}
```

Adding a faction must not require edits under `sim/core`, `sim/nav` or
`sim/combat` beyond registering the module. If a Builder finds it does, that
is a design gap to raise in the PR, not to patch around.

## 7. Data definitions

Units, structures, factions and maps are typed constant data under
`src/data/`. Example shape:

```ts
export const wardens: UnitDef = {
  id: 'compact.wardens', faction: 'compact',
  squadSize: 20, commandPoints: 20,
  hp: 90, armour: 'plated', radius: 102,          // fixed-point: 0.4 m
  speed: 640,                                      // 2.5 m/s
  weapon: { kind: 'melee', damage: 12, type: 'crush', cooldownTicks: 10, range: 384 },
  vision: 12, formations: ['line', 'column', 'square'],
  abilities: ['compact.brace'],
  render: { mesh: 'wardens', anims: ['idle', 'walk', 'attack', 'die'] },
};
```

A test validates every definition (ids unique, references resolve, numbers in
range). Balance changes are data-only PRs.

## 8. Maps

A map is typed constant data under `src/data/maps/` (see the 2026-11-28 entry in
`decisions.md`): size in nav cells, a seed, hills for the render height field, an ordered list
of rect and circle features (open, rough, blocked, cover) in whole metres, start positions and
Wellspring positions. The sim rasterizes the features into the nav grid with integer maths; the
renderer builds its height field from the seed and hills and paints the same features into a
mask texture. A Vitest test (`src/sim/nav/nav.test.ts`) validates every shipped map: starts and
Wellsprings on passable ground, starts reachable from each other, Wellsprings reachable, and
walking distances to Wellsprings symmetric within 15%.

## 9. Replays, saves and debugging

- A **replay** is `{ version, map, seed, players, commands[] }`. Recorded for
  every match, last 10 kept in IndexedDB, exportable as a file.
- A **save** is a replay plus the tick to fast-forward to. Loading re-simulates
  at maximum speed. This avoids a second serialisation format. If
  fast-forward of a 20-minute game takes over 5 seconds on the mobile
  reference device, add periodic state checkpoints (the world is a handful of
  typed arrays, so a checkpoint is a copy).
- **Debug overlay** (desktop key `F3`, or `?debug=1`): frame time, sim tick
  time by system, draw calls, triangles, soldier count, state hash, nav grid
  and flow field visualisation.

## 10. Multiplayer readiness (built in M13, designed for now)

Deterministic lockstep: clients exchange only commands, each stamped for a
future tick; every client simulates everything. Requirements already imposed
by sections 2 and 4: command-only inputs, input delay, deterministic sim,
periodic state hash for desync detection. A thin relay server (WebSocket)
orders commands and matches players. Fog of war in lockstep is enforced
client-side only, which is acceptable for casual play and is recorded as a
known limitation.

## 11. Things a Builder must not do

- Put game rules on the main thread or read sim arrays from the renderer.
- Create one three.js `Object3D` or `Mesh` per soldier, or per squad for
  anything drawn every frame.
- Allocate inside the tick loop or the render loop (no `new`, array literals,
  closures or string building in hot paths).
- Use floats, `Math.random` or wall-clock time in `src/sim/`.
- Add a dependency without stating in the PR why it is needed and its size.
