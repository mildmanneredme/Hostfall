# Procedural unit pipeline: Halden Warden test unit

Plan for the first procedurally built unit. Goal: one unit, model and motions, that Robert can
compare side by side with its reference sheet (`faction-turnarounds/halden-wardens.png`),
and a pipeline the other 12 sheets can reuse.

## Scope
- One unit: Halden Warden. Humanoid, back-carried rear sun shield, helmet with brim, shoulder
  yoke, quilted coat, oxblood tabard, vambraces, greaves, belt pouch. Facing -z, feet at y = 0.
- Clips: idle, walk, attack, die (the four ids the renderer already needs) plus a brace clip
  (shield swung forward) as the motion study the sheet asks for. Brace is preview-only until
  the sim has a stance to drive it.
- Out of scope: other units, sim changes, new unit types in the game data, cloth simulation.

## Model
- New `src/render/units/procedural/`: `skeleton.ts` (bones with parent, rest pivot), `parts.ts`
  (reuses the `Rig` shapes from `kit.ts`: lathe, tube, box, ellipsoid; adds a rounded box and
  a dished plate), `warden.ts` (the recipe).
- Every vertex is bound to one bone, rigid. Bones: hips, spine, chest, head, shield, and per
  side upperArm, foreArm, thigh, shin, foot. Two-bone limbs give knees and elbows, which the
  existing six-role rig cannot.
- Per-vertex albedo, team mask and material class as the kit already does (cloth, metal, glow).
  Oxblood is dressing, not the team mask (per the guide); the mask goes on the tabard hem
  and the shield face centre disc, where a top-down camera sees it.
- Budgets (art doc section 3): L0 up to 800 triangles, L1 up to 150, one material, 16-bit indices.
  L1 is a separate cheaper build of the same recipe, not decimation.

## Motion
- Motions are pure functions `(phase) => bone rotations`, closed form (walk is a two-phase
  gait with knee flex, hip drop, counter-rotating chest, arm swing; idle is breathing and a
  weight shift; attack is a shield-forward shoulder strike with a lunge; die is a buckle then
  topple; brace swings the shield from back to front).
- A bake step evaluates them for 16 frames per clip at 12 fps with forward kinematics and
  writes the same `frames` and `frameNormals` arrays as `Rig.bake`, so the output is an
  ordinary `UnitAsset`. Nothing at run time knows the unit is procedural.

## Performance
- Rendering path is unchanged: the VAT texture plus instanced unit renderer, one draw call per
  unit type per LOD. All skeleton work happens once at load. No per-frame allocation added.
- The preview page has a crowd mode (up to 5,000 instances) reporting draw calls, triangles
  and frame time. Cloud numbers are emulated (software GL) and reported as such; real phone
  numbers need Robert's device.

## Preview page
- `/unit-lab/` (separate Vite entry, like `/nav/` and `/bench/`, not in the game bundle).
  Left: the reference sheet (re-encoded as JPEG, about 200 KB, in `public/`). Right: the live
  unit on a turntable with clip buttons (idle, walk, attack, brace, die), LOD toggle, speed,
  team colour, crowd toggle, and a front/side/rear/raised camera set that matches the four
  sheet panels. A shot script saves a comparison image.

## Tests
- Triangle budgets, vertex count under 65,536, all frames finite, feet stay at or above y = 0
  in idle and walk, walk loop closes (frame 0 and frame N match within tolerance), bones
  are deterministic (same output twice), team mask covers at least 30% of the top-down
  projected silhouette, no `Math.random`.

## As built (this PR)
- Code: `src/render/units/procedural/skeleton.ts` (bone FK bake to `UnitAsset`), `warden.ts`
  (the Warden, `buildWarden(lod, stance, team)` and `buildWardenSet()` for
  `UnitRenderer.setUnitAssets`), tests in `warden.test.ts`. `kit.ts` `Rig` is now generic over
  the role type (no behaviour change).
- Clips: the renderer's four ids (idle, walk, attack, die). Brace is a **stance** of the same
  asset (`stance: 'brace'`: shield swung from the back to the front, crouched idle and walk,
  shield bash for attack), not a fifth clip, because the shader clip table is fixed at four.
  Wiring a stance to the sim's Brace ability would swap the asset (or add a clip id) in a later task.
- L0 790 triangles, L1 112, shadow proxy 36. Bake of both levels about 40 ms on desktop.
- Lab: `/unit-lab/` (separate entry), shots by `node scripts/unit-lab-shots.mjs`, results in
  `docs/perf/art/warden/README.md`. Bench: `models=warden` swaps it in for Compact shield infantry.

## Decision for the product owner: team colour on the Warden
The sheet makes oxblood dressing, not the team mask. Built that way ("sheet"), the owner's
colour shows only on small trim (helmet band, arm bands, tabard hem, a band on the shield) and
covers 4 to 9% of the silhouette from the game camera, against the 30% rule in art doc 1.6.
The "readable" variant paints the oxblood cloth (yoke, tabard, shield field) and the sleeves in
the team colour and meets the rule at every heading (33 to 64%), at the cost of departing from
the sheet's colours. Both are in the lab (Team colour: Sheet / Readable). Default is the
sheet; the rule is enforced on the readable variant in tests. This is a design decision, not
mine to make silently.

## Open question for review
- Bone-per-vertex rigid binding gives visible creasing at elbows and knees at Close zoom. I
  propose accepting that for the test unit (cuffs and plates hide the joints, which is also
  true of the reference) and revisiting two-bone blended skinning only if it reads badly.
