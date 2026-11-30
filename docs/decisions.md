# Decisions

Dated one-paragraph records of changes to design, architecture or budgets.
Newest first. See [08-workflow.md](08-workflow.md) "Changing the plan".

## 2026-11-29: Warden detail comes from a baked atlas, not more vertices

The product owner judged the lofted Warden (passes 5 to 8) still far from the concept art and
approved a baked detail texture. Reviewed plan (docs/art/procedural-unit-plan.md, "Proposal:
high-to-low bake"): the lofted v8 model is a source and a comparison, not the game mesh. The
game L0 is rebuilt from the same loft recipe at 800 triangles or fewer, with UVs, and gets its
quilting, weave, grain and metal wear from one RGBA8 detail atlas (normal xy, ambient occlusion,
albedo modulation) sampled once in the L0 fragment shader. L1, the shadow proxy, the impostor
and the depth pass do not use it. The L0 and L1 triangle budgets and the 4,096 vertex limit of
the animation texture are unchanged. Detail for the first version is generated from procedural
height fields per material class, tiled by the loft's UVs, rather than ray-projected from the
high mesh; a true projected bake and a capped "hero L0" tier stay open and would need their own
entry with bench numbers.

## 2026-11-28: Art target raised to high fidelity; AI-generated models

The product owner reviewed the "living relief map" mockup and found it still
too low-fidelity, asking for AAA-grade graphics, and chose AI-generated 3D
models as the asset source. The art target (art doc section 1) becomes
physically based and high fidelity: image-based lighting, a real-time sun
shadow map, GTAO, bloom, SMAA, an instanced grass field, detail normal maps
and material classes per unit vertex. The relief-map features (baked light
texture, blob shadows, cloud-sea edge) stay as the Low and Medium path, and
contour lines become an optional tactical overlay. The High preset may spend
the full desktop budgets in docs/04; phones default to Medium or Low. The
performance doc's shadow and post-processing rows change accordingly. The
art track is renumbered A-T1 to A-T12, adding real-time shadows (A-T3) and a
glTF import and bake path (A-T11) so generated models drop in as data. No
text-to-3D service is connected yet; procedural high-detail recipes are the
fallback until the product owner links one and approves its spend and
licence.

## 2026-11-28: Art direction "living relief map" and a parallel art track

The product owner judged the M1 view "horribly basic as a game" and asked
for the art to be uplifted now rather than at M12. M1's software-GL counts
leave large draw-call and triangle headroom (8 calls, at most about 220k
triangles at 10,000 soldiers against budgets of 80 to 200 calls and 300k to
2 M triangles). The one device run so far (docs/perf/M1.md section 5) shows
the pipeline works on a real phone, but it was icons-only on a flagship GPU,
so frame-time headroom is unproven until the M1 gate runs. The plan
therefore spends draw calls and triangles carefully and measures frame time
against a pinned M1 baseline (docs/perf/M1.md section 7). Art doc section 1 now defines a concrete,
original target: a sun-raked terrain with contour lines, baked terrain and
scenery shadows, a cloud-sea map edge, water, instanced decoration,
lacquered-miniature soldiers with faction materials, directional blob
shadows, squad standards, one combined post pass, ambient particles and a
UI tone. Build plan gains an art track (A-T1 to A-T10) in render, UI and
bench only, run in parallel with M2 onwards. The performance doc's shadow
row changes from "blob shadows on low and medium, a shadow map on high" to
baked static shadows plus blob shadows on every tier, which is cheaper and
consistent across devices. Budgets are unchanged; the art track must keep
Battle-zoom frame time within 2 ms of the pinned M1 baseline on the product
owner's devices.
A reference mockup and screenshots are in `docs/art/`.

## 2026-11-28: Snapshots carry a stable soldier uid; the renderer pairs by uid

The PR #7 review (M1-T2) found that the renderer paired soldiers between two
snapshots by their index within a unit type. That works for the M1 mover but
breaks with the M2 sim: snapshots hold only visible soldiers and the world
swap-removes dead soldiers, so any death or soldier crossing the fog edge
would either snap a whole unit type for a tick or blend unrelated soldiers
across the map, which in a battle disables interpolation. Architecture 4.2
now gives each soldier a uid from a FIFO ring, the snapshot's spare `pad`
field becomes `uid` (still 20 bytes), a `fresh` flag marks a soldier's first
snapshot, and 4.5 specifies uid-based pairing with snap on gap. Section 3 is
reworded: `sim/snapshot.ts` and `sim/commands.ts` may hold dependency-free
encode and decode, not only types, which is what M1-T2 already required. The
M1 renderer and mover are updated in a small follow-up PR straight after this
one; M2-T2 and M2-T4 carry the sim and worker side.

## 2026-11-28: Entry bundle budget set to 250 KB gzipped

M0-T2 needed a number for the bundle-size gate and the performance doc gave
only the 6 MB total download. The Builder chose 250 KB gzipped for the entry
script and its modulepreloads: three.js core is roughly 150 to 170 KB
gzipped, which leaves room for Preact, signals and the app shell. The Reviewer
judged it reasonable. Assets, workers and textures are outside this budget and
covered by the 6 MB download figure. Revisit at the M1 gate, when the real
renderer is in.

## 2026-11-28: Host on Vercel, retire the GitHub Pages deploy

The product owner asked to deploy through Vercel and imported the repository there.
`vercel.json` (PR 16) sets the Vite build, the `dist` output and a redirect from
`/bench` to `/bench/`. The GitHub Pages deploy job is removed from `ci.yml`; the `check`
job still gates every PR. Vercel deploys come from its own Git integration, so CI no longer
publishes anything. Docs 03 and 09 now name Vercel. The relative Vite `base` stays, so the
build still works from any static host path.

## 2026-11-28: L2 impostors start at 4 px

Device runs showed a portrait phone at the Battle zoom stop (80 m across) renders a 5.3 px soldier,
which the 6 px L2 floor turned into squad icons only. docs/04 says L2 impostors at default battle
zoom on mobile, so the L2 floor is now 4 px (Standard and Mobile floor) and 3.5 px (High). Zoom
stop definitions are unchanged. `/bench` gained `lod=0..3` to force a level for measurement.
Decided by the Builder under the product owner's standing delegation (threshold tuning is part of M1-T6).

## 2026-11-28: Maps are typed data with painted shapes, not PNGs

docs/03 section 8 described a map as JSON plus two PNGs (heightmap, feature mask). The sim runs in
a worker with no image decoder and must stay integer-only, so M3-T1 ships maps as typed constant
data in `src/data/maps/`: size, hills, a seed, and an ordered list of rect and circle features
(open, rough, blocked, cover) in whole metres. `sim/nav/grid.ts` rasterizes the features into the
nav grid with integer maths (cell centre in doubled metres, no square roots). The renderer builds
its height field from the seed and hills and paints the same features into a one-byte mask
texture; `tests/map-agreement.test.ts` checks the two rasterizers agree on every cell. PNG authoring
can return later as an import step that emits this data. Validation runs as a Vitest test over every
shipped map (`src/sim/nav/nav.test.ts`) instead of a separate Node script, which would need a TS
loader. Wellspring fairness is checked as sorted walking distances per player within 15%.
Decided by the Builder under the product owner's standing delegation.

## 2026-11-28: Sim benchmark tolerance widened from 15% to 35%

The M2-T5 gate compares a stress run with a calibration loop. On GitHub runners it measured 4.1 to
4.2 on most runs but 5.06 and 5.20 on two consecutive runs of PR 32, with no change to the code the
stress run executes (both numbers came from the best of 15 paired rounds, so it was not a passing
stall). The calibration loop is ALU bound and the stress run is memory bound, so the ratio shifts
between CPU types. 35% (limit 5.66) covers the observed spread and still fails the deliberate
regression used to prove the gate (8x extra loop, ratio 6.5). The absolute 12 ms tick ceiling is
unchanged. Decided by the Builder under the product owner's standing delegation.
## 2026-11-28: Stress benchmark re-baselined for the real movement systems

M2 benchmarked the stress scenario on the placeholder straight-line mover (ratio about 4.2, 0.09 ms
per tick). From M3-T6 the scenario runs the real pathing, squad-move and soldier-steer systems, so
the same gate now measures the code that matters: 3.2 ms per tick at 10,000 soldiers, ratio about 54
(three local runs: 53.6, 53.8, 55.8). The baseline in `bench/baseline.json` moves to 54 with the same
35% tolerance. The run is 300 ticks of 6 paired rounds to keep CI time down (about 19 s for the whole
bench file). Separate `march` and `swarm` runs gate the absolute budget from docs/04: mean tick under
12 ms and p99 under 30 ms at the 10,000-soldier desktop tier cap.

## 2026-11-28: Sim benchmark compared with the base commit on the same runner (issue #34)

**Decision.** In CI the stress benchmark is gated against the base commit timed on the same
runner (`scripts/bench-ab.mjs`), with a 20% tolerance on the median of three processes per side. The committed
baseline (`bench/baseline.json`, 35%) stays as the fallback when no base timing exists
(pushes to main, local runs, or a base that lacks an API the benchmark uses).

**Why.** The 35% tolerance (decision above) was an interim fix for runner CPU types shifting the
ratio. Timing both commits on one machine removes the shift, so the gate can be tighter and
also catches regressions that a loose committed ratio would miss. Recorded under the product
owner's standing delegation; supersedes the tolerance part of the earlier entry.

**Why 20% and median of 3.** One process of identical code ranged 58 to 68 (once 44), so a 15% single-run gate failed spuriously. The committed 35% check still runs alongside so a series of small regressions cannot all pass.

**Checked.** A deliberately low base ratio fails the gate; a real base passes; the workflow
passes `BASE_SHA` from the pull request's base.

## 2026-11-28: CI job timeout 15 to 30 minutes

The `check` job was cancelled at the 15 minute limit on #47 with every e2e test passing so far: the runner
was about five times slower than usual (selection specs took over a minute each, locally 12 seconds), and the
suite has grown to 46 e2e specs. A healthy run takes 10 to 11 minutes, so 15 left no room for a slow runner.
The limit is now 30 minutes. It is only a cap; it does not change what runs.

## 2026-11-28: Order commands (M4-T4)

**Decision.** The command set grows by four types: AttackMove (4), Stance (5), Formation (6) and Face (7,
the face-drag). Face carries the dragged line's length as the squad's frontage in 2 m steps in bits 1 to 7
of `flags` (bit 0 stays the queue flag), so `Command` keeps its shape and replays need no new field. The
sim stores it per squad (`frontage`, hashed), caps the formation's room by it, and a plain move or a new
formation clears it. Face takes its final facing on arrival, like every order whose `arg` is not 0xffff.
Docs/05's face-drag reading is kept: move to the start of the drag, face along it, as wide as it is long.

Player orders leave the main thread without a tick; the worker stamps them `tick + INPUT_DELAY_TICKS`
(`stamp` on the command message). The main thread only knows the tick of the last snapshot, which can lag
a busy sim, so stamping there would make orders late. Replays record the stamped command, so they still
replay exactly.

**Known limits.** A queued Face keeps the squad's current frontage rather than its own (frontage is
per squad, not per order). Hold is terminal: orders queued behind it never run. Attack-move and Retreat
walk like a move until M5 adds targeting. Order lines are tracked on the main thread from what was
ordered (the snapshot carries no orders); an order is dropped when the squad reaches it or stands still
for 12 ticks of sim time.

## 2026-11-28: Light bake at 2 m texels (load-time cost on phones)

**Decision.** The baked light texture (art doc 1.4) is computed at 2 m per texel on every preset,
not 1 m (Low, Medium) and 0.5 m (High) as the art doc says. The constant is
`GAME_TEXEL_METRES` in `render/terrain/lightBake.ts`.

**Why.** The bake is main-thread JavaScript before the first frame. On a software-GL cloud
container it took 1.1 to 1.2 s (art report section 4) against the 300 ms phone target in art
doc 1.10. The source data is 2 m (terrain cells and canopy cells), so finer texels only
interpolate it; 2 m texels cost a quarter of the CPU. The sun shadow map covers close-up detail
on Medium and High.

**Checked.** Bake time before and after is in the A-T13 README; shots show the baked shadows are
unchanged at Theatre and Strategic. The phone number is still unmeasured: the product owner's
run list in `docs/perf/art.md` records it. If a phone is still over, the next step is baking in
a worker or at build time (M12-T1).

## 2026-11-28: Desktop bindings, control groups and the temporary touch HUD (M4-T5)

The docs' QWER stance row collides with WASD pan, so the defaults are: A attack-move (then click), H
hold, Z X C V for the four stances, Shift+1 to 5 for the five formations, Ctrl (or Cmd) + 1 to 9 assigns a
control group, 1 to 9 recalls it and a double tap jumps the camera to it, Space jumps to the last alert,
Escape toggles pause. Pan is WASD or the arrows; zoom is +/- (also numpad and PageUp/PageDown). Chords match
exactly, so Ctrl+1 and 1 never fire together. All of it lives in one table (`bindings.ts`) with remap
overrides saved to localStorage; every storage access is guarded so a blocked store only loses persistence.

The touch HUD is deliberately minimal and temporary (Select, Multi, Paint, Queue left; Attack, Hold,
Deselect and the zoom rocker right; a settings fold-out). Buttons are at least 44 CSS px. Edge scroll and
haptics are off by default and persist. The real touch HUD (army bar, minimap) comes with the UI track.
Escape pausing is a dev convenience for now; it moves to a menu when the game has one.

## 2026-11-28: Combat core: targeting, damage, height (M5-T1 to T3)

Unit and weapon data live in `src/data/units.ts` with `validateUnitDefs` (one message per problem, naming
unit and field). The four neutral test units are not any faction's roster.

**Targeting** looks at each squad once every 4 ticks and keeps its target while it lives and is within
1.5 times the acquire range (the vision radius). A holding squad looks only within weapon range plus 4 m
(centre-based queries need a footprint allowance). Pursuit reuses the order queue: the system pushes one
Move to the front of the ring and drops it when the squad is in range or the target is gone. It only does so
when the player's queue is empty or its front order is an attack-move, so player orders always win.
Aggressive closes to 80% of weapon range; Skirmish backs off to 75% when the enemy is inside 50%; Hold and
Passive never move. Counter-value weighting is not built yet.

**Damage** follows docs/01 section 5: a squad attacks once per cooldown (staggered by id) with
`soldiersInContact x weaponDamage`, spent on target soldiers nearest the attacker first. Contact means
within weapon range of a living target soldier; melee is limited to two attackers per defender.
Modifiers in order: type versus armour, arc (flank +25%, rear +50%, rear counted as flank for blob and
ring), cover (-40% for ranged, by the target centre's cell), high ground, veterancy. Rank thresholds are
400, 1200 and 3000 damage dealt, +5% damage per rank (my numbers: docs/01 gives none). Cover protects against
ranged weapons only. Faction state joins the chain in M7.

**High ground.** docs/01 gives ranged squads +20% range against lower targets (2 m or more). I also give
+10% damage; the doc lists high ground among the damage modifiers without a number. Height in the sim is the
map's hills only (`nav/heights.ts`, the renderer's smoothstep profile in integer maths); the renderer's
noise is cosmetic and never read by rules. This supersedes the comment in `render/terrain/heightField.ts`
that the sim never reads heights.

**Known limits.** Targeting does not use the high-ground range bonus (damage does). Veterancy xp is held in
the combat state, not the world; only the rank is hashed. Artillery is skipped until shells (M5-T4).

## Shells (M5-T4)

Interim numbers under the product owner's standing delegation; change freely in a docs PR.

- A shell aims at the target squad's centre as it is when the gun fires. A target that walks away from the aim point during the flight is missed.
- Blast damage falls from 100% of the weapon damage at the centre to 50% at the rim (then times the type-versus-armour percent). No arc, cover, high-ground or veterancy modifiers apply to shells.
- Friendly fire is on: every soldier inside the radius is hurt, whoever owns it.
- Deploy: an artillery squad counts up while it has no orders and resets as soon as it has any (pursuit moves included). It fires once the count reaches the unit's `deployTicks`, then every cooldown, only at targets between its minimum range and range.
- Landing is two-phase: hit points first, reaping after, because the soldier hash is only valid until soldiers are removed.

## Presentation events in the snapshot (M5-T5, sim side)

- The snapshot gains an event section after the soldiers: `fxEvents` records of 24 bytes (`FxKind`: Shot, Hit, Death, ShellLaunch, ShellImpact), at most 512 per snapshot; a full queue drops its oldest half so the newest events survive. `shellEvents` in the header counts the shell launches and impacts among them. Layout and kinds are documented in `src/sim/snapshot.ts`.
- Events are queued by the combat systems in `world.fx` and drained when the snapshot is written. They are presentation only: nothing reads them back and they are not hashed.
- Events are per volley, not per soldier: one Shot and one Hit per squad attack, one Death per kill. Renderers fan these out into pooled particles.
- Morale and squad strength bars are not in this change: morale does not exist in the sim until M7 (faction state). Banner health can be derived from soldier counts per squad until then.

## M5-T6 (vision and fog) deferred behind the first playable

Fog needs a per-player visibility grid, a snapshot filter and a terrain shader pass. None of it is needed to play a match against the AI, and the first playable (M8) is the priority, so vision and fog move after M8. The M5 gate in the build plan is met without it on the performance side (docs/perf/M5.md); the "enemies in fog are absent from the snapshot" test arrives with the task. The AI will be allowed to see the whole map until then.

## Economy core and the faction contract (M7-T1)

Interim numbers and choices under the product owner's standing delegation; change freely in a docs PR.

- **Flux** is banked in thousandths (`FLUX_SCALE`) so a per-tick rate stays an integer. Each owned Wellspring emits 2 Flux per second (`DEFAULT_EMIT_PER_TICK` 200). Wellsprings do not deplete yet (`remaining` is unused).
- **Ownership is derived, not stored by hand.** Every 5 ticks a Wellspring belongs to the owner of the first finished capturing structure within 8 m of it (lowest structure index wins a tie), else nobody. Losing the structure releases it; there is no capture timer. Factions that capture differently (Skein Rootmat, Kilnborn Foundry) will set ownership from their own systems when they arrive.
- **Emission credits the owner directly.** The Compact's Convoy delivery (M7-T5) replaces this for that faction: a faction system will zero its Wellsprings' direct credit and deliver by convoy instead. The hook for that is a faction-side flag, added when T5 needs it.
- **Command Points** are `commandPoints` of a full squad pro rata by soldier count, rounded up per squad. `cpCap` per player is set by the match setup (scale tier divided by players, docs/01 section 7). `canFieldSquad` is the check production uses.
- **Structures** are placed with their cost paid up front and finished by builder squads within footprint + 6 m, one progress tick per builder squad per tick. Unfinished structures capture nothing and do not count as anchors.
- **Win conditions** run in the WinCheck phase. Annihilation: a player is defeated when they had a finished anchor and now have none, or when their faction's `isDefeated` says so. A player who never had an anchor is not defeated by having none, so the anchor-less skirmish scenario is unaffected. Dominion: more than half of all Wellsprings (exactly half is not enough) held for 1,200 ticks (120 s) in a row; losing the majority resets the count. When one player is left they win; when none is, the match is a draw (`MatchResult.Draw`, -2, outside the player id range). A finished anchor is recorded the moment it is placed or completed, so losing it before the next win check still defeats its owner.
- **Contract.** `FactionModule` (`sim/factions/contract.ts`) carries unit and structure data, builder unit ids, systems and `initPlayer` / `isDefeated`. Faction-only commands and the AI module are left out of the interface until M7-T7 and M8 need them, rather than shipping untested placeholders. A stub faction plays a match through the core without edits under `sim/core`, `sim/nav` or `sim/combat`.
- **Not yet connected:** the host still reports the winner of the `?scenario=battle` match from its own squad count; switching it to `Economy.winner` happens with the first scenario that places structures (M7-T3). Structures cannot be damaged by combat yet: `damageStructure` exists and is tested, targeting them is part of M7-T3 with the HUD.

## Production and the structure commands (M7-T3, sim side)

- **Four new commands**: `Train` (8), `Rally` (9), `CancelTrain` (10) and `Build` (11). The first three carry the structure index in `squadIds[0]` (structures number below 512, squads below 1,024, so the existing shape check holds); `Build` names builder squads as usual with the structure kind in `arg` and the spot in x, z. The core command queue does not know them: it hands any type above `Face` to an `extension` hook that `registerProduction` installs, so the core stays free of economy rules.
- **Units get `cost`, `buildTicks` and `builtAt`** (the structure ids that produce them). The neutral test units have cost 0 and are built nowhere.
- **Flux is paid at queueing and refunded on cancel** (last queued squad only). Queues hold five squads. The head advances one tick per tick while its structure stands; finished, it waits without losing progress until the owner has the Command Points. A destroyed structure's queue is dropped without refund; the slot is reset when it is reused.
- **A new squad appears just south of its structure**, soldiers placed in formation, and walks to the rally point if one is set.
- **Build** pays the structure's cost when the command executes, places it unfinished, and queues a Move to the spot for each named builder squad; builders finish it by standing in reach (M7-T1). One structure per command, however many squads are named.
- **Not done yet in M7-T3**: the HUD for any of this (waits for the art track's panels, #57), fieldworks (trench, stakes) and Sapper obstacle clearing, and structures being attacked by combat.

## Supply (M7-T4)

- **Interim numbers** (product owner may change): supply radius Bastion 40 m, Depot 30 m, Signal Mast 40 m; ammunition reserve 90 s (900 ticks); reinforcement one soldier per 2 s per squad. All are data or named constants (`supplyRadius`, `AMMO_TICKS`, `REINFORCE_TICKS`).
- **Links.** A finished structure with a radius is *linked* when a chain of structures of the same owner, each pair within the sum of their radii, reaches a finished anchor. Recomputed every 5 ticks, so cutting a Depot unlinks everything downstream within half a second.
- **In supply** means the squad centre is inside a linked structure's radius. In supply: reserve full, reinforces for its pro-rata Flux. Out of supply: the reserve runs down; at zero the squad fires every other volley (`Combat.halfRate`) and cannot reinforce. At most four soldiers are added per tick across all squads.
- **Only players who have ever had a supply source** (`supplyOn`) are affected, so other factions and the anchor-less scenarios are untouched. Supply state is hashed.
- **Reinforcement** respects the Command Point cap (each added soldier costs its share of the squad's points) and the per-tick limit rotates its starting squad, so no squad is starved. Supply is a structure graph plus radius test, not a nav-grid layer as docs/07 words it, and "linked by a road" (docs/02) is not modelled yet; the M7-T7 overlay will need a grid or texture for both.

## Convoys (M7-T5)

- **Flux held by a convoyed structure (the Depot) waits in its stock** and is the owner's only once a Convoy squad delivers it to an anchor. Wellsprings held by an anchor (the Bastion) still credit directly. The emission rate is unchanged, so convoys move income, not create it.
- **Automatic routing.** A Convoy at rest takes the lowest-numbered finished Depot of its owner with at least 10 Flux in stock and no Convoy on its way, loads up to 20 Flux per soldier (60 for a full squad), drives to the nearest finished anchor and credits the cargo on arrival. A destroyed Convoy takes its cargo, a destroyed Depot its stock. The only player order is `Halt` (command 12), a toggle: the command queue rejects every other command for a Convoy (`queue.locked`), and the system re-sends the route every 5 s and on resume. Routes are straight Move orders: no roads yet.
- **Unarmed units.** `UnitDef.unarmed` (Ensign, Convoy) never acquires a target or pursues; they can still be hit. `UnitDef.convoy` marks the carriers. Convoys are produced at the Bastion like any squad.
- **Not yet:** convoy-hunting bonuses, AI protection of routes, a HUD for stock or Halt, and nav-aware route avoidance.

## Morale, rout, battle lines, officers (M7-T6)

- **Morale** is kept as a loss from full in tenths of a point (0 to 1000 = Morale 100 to 0). A hit costs 1 point plus 4 per soldier killed, doubled for a flank or rear attack, reduced 15% in a battle line and 25% with an officer attached. At 0 the squad **routs**: it drops its target, ignores player orders, runs 40 m from its attacker and drags friendly squads within 25 m down by 15. Recovery is 1 point per second after 5 s without a hit; out of ammunition (`halfRate`) it drains 1 per second instead, but never to a rout on its own. All numbers are named constants in `combat/morale.ts`: interim, the product owner may change them.
- **Rally** at 40 Morale after 10 s without a hit, when the squad is inside its supply net (`Combat.unsupplied` is 0, set by the supply system; scenarios with no economy are always supplied) or has an officer with it.
- **Battle line.** Line-formation squads of one owner whose centres are within 48 m, facings within 45 degrees and offset along the facing under 12 m. Each gets +15% morale resistance and its flank hits count as frontal. Recomputed for one tenth of the squads per tick.
- **Officers** (`UnitDef.officer`, the Ensign): an idle officer attaches to the nearest armed friendly squad within 12 m and follows it. The host gets the 25% resistance and rallies in place. Any order the player gives the officer sets it free.
- **Officers never rout**: they take no morale loss. **Shell fire** counts: a squad caught in a blast takes one hit per volley (no arc) and its last-hit time updates, so bombardment can break a squad and keeps a routed one from rallying. When supply is wired into the game, `registerSupply` must be given `combat.halfRate` and `combat.unsupplied`.
- **Doctrine.** Square is the existing Ring formation: no flank or rear arcs, deals 50% damage. Column deals 60%. Line is unchanged (flank +25%, rear +50% already). **Not done:** a Square that cannot move, Column movement speed bonus, and morale in the snapshot and HUD.

## Production intents and seat switch (builder, M7)

New intents for the production panel: `train {structure, unitType}`, `cancelTrain {structure}`,
`rally {structure, point}` (screen point), `halt` (toggles the selected Convoys) and
`seat {player}` (two players on one device; clears the selection). Train, CancelTrain and Rally
name the structure in `squadIds[0]`. The panel only emits intents; `orderControl` builds the
commands. Build placement is a later intent.

## Abilities: Brace, Volley, Deploy (builder, M7-T7)

The `Ability` command (13) uses the ability in slot `arg` (0 or 1) of the squad's unit definition;
the kind comes from the part of the ability id after the last dot.

- **Brace** (Wardens, toggle): the squad cannot move and takes 67% of frontal damage (the design's
  +50% frontal armour is 1 / 1.5).
- **Volley** (Fusiliers): loads one volley, used by the next attack within 10 s: 150% damage and
  an extra 10 Morale lost by the target. Recharge 30 s. The design's "state damage" half of Volley
  waits for the Wither and Heat state in a later task.
- **Deploy** (Field Battery, toggle): reads as Pack. A packed battery does not deploy and cannot
  fire. Unpacked it deploys on standing still, as before.

Routed squads cannot use abilities and drop Brace and any loaded Volley. These numbers are interim
and for the product owner to confirm.

Brace holds in any stance (including Skirmish and a stance change after bracing): it uses a locked
hold (`HALT_LOCKED`) that ignores both the front order and the stance.

**Ability input.** The `ability` intent (`id` = slot) sends the Ability command for the selected
squads. Desktop keys: Q for slot 0 and E for slot 1, active only while something is selected, in
the rebindable table (`ability1`, `ability2`). The sandbox UI delta carries per-squad ability flags
(`AbilityBit`: braced, packed, volley loaded, volley ready) for the HUD buttons.

## Structures can be destroyed (builder, M8)

Squads now fight structures. A squad that is not engaged with enemy soldiers and stands within
its weapon range plus 4 m (the structure's footprint) of an enemy structure hits it once per
weapon cooldown, for its soldiers times their weapon damage, scaled by 20% (`SIEGE_PCT`) because
structures have far more hit points than soldiers (a Bastion 4000, a Muster 1200). Nothing here
moves a squad. The skirmish AI marches on the nearest enemy structure once no enemy squad is left.
Destroying a player's Bastion defeats them, so a match can now end by destruction. The 20% and
the 4 m reach are interim and for the product owner to confirm.

`npm run match -- --expect 0|1|2|none` exits non-zero when the result differs.

## Skirmish shell on the economy rules; 2v2 map deferred (builder, M8-T4)

The main menu now starts the sandbox scenario (full economy, one human seat, the AI in seat 1)
instead of the earlier battle scenario. The result screen shows the outcome, game time, army size
(Command Points in use) and Flux in hand for both sides, with Rematch (same settings) and Main
menu. A loading panel shows until the first snapshot. The 1v1 maps are the two existing ones. The
2v2 map is deferred: the sandbox, the economy and the AI are written for two seats, so 2v2 needs
a seat count and team rules first (a separate task, product owner to confirm the order).

## Skirmish AI levels differ in income, not only in speed (builder, M8)

Matches between the AI levels were stalemates: the fights are even (the levels differ only in how
fast and how well they think, with no hidden bonuses), so a hard AI could not finish an easy one
(hard v easy: 2 of 10 matches reached 30000 ticks with no result, the rest took 22 to 40 minutes
of game time). Targeting the Bastion earlier did not help. What separates the levels is now
income: after its army structure is training, the AI raises Depots on free Wellsprings, up to 1
(easy), 3 (normal) and 3 (hard), with a Convoy for each. Hard and normal now beat easy in every
run of a 10-shift tally from either seat, in 9000 to 12500 ticks (15 to 21 minutes). The numbers
are interim and for the product owner to confirm. Known gap: equal-level matches can still
stalemate (normal v normal 2 of 8 and hard v hard 2 of 10 reached the cap), and hard is only a
little ahead of normal because both take the free Wellsprings; a harder hard needs a design
choice (for example contested Wellsprings or an earlier second army structure).

`npm run match -- --shifts N` tallies seat wins over N perturbed runs; the seed does not change a
match.

## Replays: last five skirmishes in local storage, played back by re-running the sim (builder, M8-T5)

Date: 2026-11-29. Status: interim, for the product owner.

- The worker records every sandbox match (the sim's own recorder) and sends the log once, the
  tick the match is decided. The page keeps the last five in local storage (about the size of the
  command log, no snapshots). The main menu lists them; "?replay=<id>" plays one back by running
  the same sim with the recorded orders at the recorded ticks. Player input is ignored in a replay.
- Local storage, not IndexedDB, for now: the log is small, and M9-T2 owns the settings and storage
  layer. Storage failures (private window, full quota) mean no replays, never an error.
- Not done: a replay file to share, speed and pause controls tuned for watching, and resume of an
  unfinished match (M9-T5).
- A replay made before a sim rule change no longer plays out the same. Instead of a hand-kept
  version number (which would go stale), playback compares its own state hash with the recording's
  checkpoints and shows a notice at the first mismatch. A replay shows a "Replay" badge and hides
  the production and ability controls.

Note (same entry): the state hash used to include the soldiers' "fresh" flag, which the worker
clears when it writes a snapshot, so a recording and its playback could hash differently just
because snapshots were delivered at different times. The hash now leaves that presentation bit
out. Replays saved before this change were checkpointed with the old hash and will show the
"another version" notice.

## M9-T1: quality governor instead of a hidden start-up benchmark

- The doc 04 start-up probe (2 s hidden render) is replaced by a start-rung guess (remembered
  preset, else coarse pointer / core count / device memory) plus the runtime governor, which
  corrects a wrong guess within seconds. A hidden benchmark delays first paint and measures a
  cold shader cache; the governor measures the real match. Revisit if reference-device runs show
  the first seconds are too rough.
- Governor ladder: High, High at 0.8 resolution, Medium, Medium 0.8, Low, Low 0.8, Low 0.6
  (doc floor). Down after 2 s over 1.15x target, up after 10 s under 1.05x target; a rung that
  failed soon after a step up is not retried. Past the last rung it turns on the 30 fps cap.
- Phones (coarse pointer) start with the 30 fps cap. The 60 fps toggle and the manual quality
  override arrive with the Settings screen (M9-T2). The scale tier is not touched mid-match.
- Off under `?quality=` and under automation (`navigator.webdriver`), so tests render a fixed
  preset. Rendering stops when the page is hidden (requestAnimationFrame); stalled windows are
  not counted as load.

## M9-T2: graphics settings

- The menu and the in-match gear panel offer Graphics (Auto, Low, Medium, High) and Frame rate
  (30 or 60). Auto leaves the governor in charge; a fixed preset pins the ladder at that
  preset's full resolution. Choosing a frame rate locks the cap; until then the governor may turn
  the 30 fps cap on by itself and the row shows what it chose.
- Stored in localStorage (`hostfall.graphics`), like input settings and replays. IndexedDB (the
  plan's wording) buys nothing for a few bytes; it joins when saved matches need it (M9-T5).
- Key remapping has no screen yet: bindings exist and persist, the editor is deferred to the
  accessibility pass (M9-T6) where keyboard-navigable menus are built.

## M9-T3: installable, offline, auto-pause

- Manifest (`display: fullscreen`, landscape, maskable icon) and a service worker written by the
  build (`offlineWorker` in vite.config.ts): it precaches the game (entry, chunks, sim worker,
  High's post chunk, unit manifest, icons) and leaves the bench, nav and unit-lab pages and their
  models out, so the install stays small. Cache version is a hash of the files' contents.
- New versions install in the background and wait; an "update ready, Reload" prompt swaps them in
  only when the player accepts (never mid-match). The worker is off under `?nosw` and under
  automation, so tests never see a stale cached build.
- Hiding the page pauses the sim and resumes it on return unless the player had paused it.
- Fullscreen button on the menu where the browser supports it (not iPhone Safari, which relies
  on the home-screen install); landscape is locked where the API allows.
- Not done: a custom install prompt (the browser's own is used), push or background sync.

## M9-T4: foldable layouts

- `app/foldable.ts` reads the viewport segments (`visualViewport.segments`, else the older
  `getWindowSegments()`), feature-detected and re-read on resize, on the segment and posture media
  queries' change events. `ui/foldLayout.ts` (pure, unit-tested) turns them into a plan.
- Two segments side by side (a vertical hinge): the battlefield takes the first, every control the
  second. Stacked (tabletop): battlefield on top, controls below. Nothing is placed in the gap, so
  nothing interactive sits under the hinge. No API, or anything else: one surface, and the
  size-based layouts apply unchanged (they already fit the cover and inner screens).
- To make a segment host the whole HUD, `#overlay` is now a layout-contained size container: HUD
  panels that were `position: fixed` resolve against it, and their `vw` widths became `cqw`. In a
  single layout the overlay is the viewport, so nothing moves there.
- Fold and unfold are a resize: no reload, state kept. In single-player the sim pauses for 600 ms
  around the change and resumes unless the player had paused it.
- The doc's tabletop "full control deck" and the phone-style layouts inside a narrow segment are not
  designed yet: the existing HUD is reused inside the segment. Revisit with the HUD layout work and
  after a real foldable test. The Device Posture API is read only through its media feature.

## M9-T5: save and resume by re-running the log (builder)

Date: 2026-11-29. Status: interim, for the product owner.

- A sandbox match is autosaved as its command log, the same thing a replay is: setup plus the
  orders and a state hash every 50 ticks. The worker sends what the log gained about every 10
  seconds of game time and whenever the match pauses (so hiding the tab, which auto-pauses, saves
  at once). The page keeps the whole log in local storage under one key; starting another match
  replaces it and a decided match clears it (the finished match is kept as a replay instead).
  Closing or crashing the tab loses at most the last 10 seconds of game time: the match resumes
  from the last save, which is a real, consistent earlier state.
- Resume re-runs the log without drawing, as fast as the worker can, shows a percentage, then waits
  paused at the saved tick so the player can look around first. It is exact because the sim is
  deterministic; the log it records while re-running is the same log, so saving carries on without a
  seam (a test compares the state hash after resume and 300 ticks later with an uninterrupted run).
  Cost is about the cost of the match so far: an idle 10,000-soldier 3000-tick run re-ran in 0.9 s
  here; a long busy battle takes as long as its ticks (no real-device numbers).
- If the sim has changed since the save, a checkpoint hash no longer matches: resume stops and says
  the match was made by another version, with a button that discards it. No state snapshots are
  stored (they would be large and would go stale with every sim change); checkpointed snapshots
  stay an option if re-run time ever hurts.
- Local storage, not IndexedDB: the log is small (a few hundred KB at most) and the replay store
  already works this way. A full quota or private window means no autosave, never an error.

## M9-T6: accessibility (builder, under the standing delegation)

- Team identity never depends on colour alone: every squad already carries its owner's banner
  sigil, and the minimap marks the local seat. Colour-blind palettes are an extra, not the only cue.
  Palettes (menu and in-game gear panel): Default, Blue and orange, Teal and vermillion, Light and
  dark. The pairs differ in lightness as well as hue so they hold for the common colour-vision
  types. The palette rewrites the shared team colours in place, so units, impostors, standards,
  structures and the minimap all change on the next frame without a reload.
- Reduced motion: there is no camera shake or flashing in the game. "Reduced" holds the ambient
  animations still (banner cloth, mote drift, ember flicker, selection-ring dash, production
  pulse); movement and combat stay readable. Choice is Auto (follow the OS), Reduced or Full.
- Interface size 80, 100, 120, 140 percent through CSS `zoom` on the overlay (needs Firefox 126 or
  later; older Firefox shows 100 percent). Touch targets grow with it, never below 44 px; the gear
  panel scrolls inside the screen when it would grow past it. Pointer mapping already uses
  fractions of the element rect, so zoom needs no input changes.
- Keyboard: one tab stop per choice row with arrow keys, Home and End; a visible focus ring
  replaces the removed outline; the start button has focus when the menu opens.
- Settings are in local storage (`hostfall.accessibility`); failure to read or write is silent.
- Not built: the key-remap editor deferred from M9-T2.
- Gate: `docs/perf/M9.md` records that the real-device full-match run was not performed.

## AI stalemates and a stronger "hard" (builder, under the standing delegation)

- Measured with `npm run match -- --shifts 6 --max-ticks 30000` (normal vs normal, hard vs
  normal both ways, hard vs hard): 8 of 24 matches reached the 50-minute limit with no result, and
  hard beat normal only about as often as it lost.
- Two causes, both in the skirmish AI. A squad that fell back at the retreat threshold was never
  ordered again, even after it was built back up to full strength at the rally point (the sim
  restores squads there), so armies shrank by attrition. And a squad built after the first wave
  attacked alone the moment it appeared and was beaten in detail.
- Fixes: a retreated squad that is back at 70 percent of its size at the rally point rejoins;
  after the first wave, fresh squads wait at the rally point until `reinforce` of them are there
  (easy 0, i.e. unchanged, normal 3, hard 4) and go together, or until the oldest has waited 60 s
  so that a small army never waits forever. No hidden bonuses on any level.
- Result with the same runs: 2 of 24 hit the limit; hard won 7 of the 10 decided matches against
  normal. Seat 1 still wins most same-level matches (4 of 6 normal, 5 of 6 hard): a seat bias that
  is a separate issue (map or tick order), not changed here.
- Tried and dropped: a fourth Depot for hard changed nothing (the map offers three reachable
  Wellsprings), so hard stays at three.
