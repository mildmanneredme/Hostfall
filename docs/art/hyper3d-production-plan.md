# Hyper3D production plan: every model in the game

Status: proposal for the product owner, 2026-11-29. Nothing here changes design, budgets or
architecture; it plans how to fill `docs/06-art-and-audio.md` section 3 with Hyper3D output.
Sources: `docs/02-factions.md`, `docs/07-build-plan.md`, `docs/art/faction-turnarounds/` (the official
art direction), the Warden evaluation in `docs/perf/art/warden/hyper3d.md`, and Hyper3D's pricing and API
pages read on 2026-11-29 (links at the end).

## 1. Recommendation in short

1. **Fix the input before the output.** Only 10 of the 36 launch models (13 of 39 with the Courts) have a reference sheet. Every
   other model first gets a four-panel sheet in the same style (front, side, rear, raised), approved by
   the product owner. Hyper3D is only as good as its input, and the sheets are the art direction.
2. **Feed Hyper3D the sheet as labelled views, not the whole sheet.** Crop the four panels and send
   them as a multi-image job (front, side, rear, raised), with a short text prompt naming materials and
   the pose.
3. **Turn textures ON this time.** The Warden export had no texture, so we projected the sheet's
   painted colour onto it, which caused most of the remaining faults (sheet shading, smears, about 20%
   flat fallback texels). Generate with PBR material and de-lighting, and bake Hyper3D's own albedo
   onto the game mesh. Keep sheet projection as a fallback only.
4. **Generate high, decimate ourselves.** Download the high-poly triangle mesh (Raw) with a 2K PBR
   texture. Our tool decimates to the budget (800 triangles, 2,500 for Massive units), bakes normal,
   occlusion and albedo, splits rigid parts (shields, guns, wheels) and rigs. One config file per
   asset, not one script per asset.
5. **Rig in our tool, not in Hyper3D.** The game needs 4 clips baked to the vertex animation texture
   per unit type. Humanoids reuse the 52-bone skeleton that Hyper3D already exports, with weights
   transferred to the low mesh. Non-humanoids (six-legged Skein, four-legged Glazier, wagons, the
   Foundry) get a small rig per body plan in the tool, because Hyper3D's auto-rig targets humans and
   animals and is API-only.
6. **Run it in two phases.** Phase A (now): the product owner generates 3 lock-in models by hand on the
   existing Creator plan, so we lock the settings. Phase B: either keep hand-running on Creator (about
   5 to 6 hours of the product owner's time in total) or upgrade to Business for one month (+$90 to $120)
   so the build threads run every generation through the API. Section 6 compares them.

Rough total: about 47 Hyper3D generations with redos, 25 to 75 credits, inside one or two months of
the current plan. The real cost is the product owner's time on sheets and approvals (section 8).

## 2. Inventory

Budgets from `docs/06` section 3: L0 up to 800 triangles (Massive up to 2,500), L1 up to 150, one
material. Structures have no triangle budget in the docs yet; this plan proposes **3,000 L0 / 600 L1**
for a structure and 1,200 for a fieldwork piece (structures are few and not instanced per soldier, but
they still cast shadows). That proposal needs the product owner's approval as a docs change.

"Sheet" means a turnaround sheet exists in `docs/art/faction-turnarounds/`. "Rig" is the body plan the
tool rigs. "Parts" are rigid pieces modelled or split separately so they can be socketed or swapped.

### Halden Compact (in game now, M7)

| Asset | Kind | Sheet | Budget | Rig | Parts / notes |
| --- | --- | --- | --- | --- | --- |
| Warden | Unit | yes | 800 | humanoid | shield (back carry and brace sockets) |
| Fusilier | Unit | no | 800 | humanoid | rifle with bayonet |
| Outrider | Unit | no | 800 total | rider humanoid + original mount | the mount is our own design; needs a sheet first |
| Sapper | Unit | yes | 800 | humanoid | square pack, tools as props |
| Field Battery gun | Unit | no | 800 | wheels, barrel recoil | crew of 2 to 3 reuse Fusilier or Sapper body |
| Bulwark | Unit, Massive | no | 2,500 | walker (two legs) | |
| Ensign | Unit | no | 800 | humanoid | carries the squad standard pole |
| Convoy wagon | Unit | yes | 800 | 4 wheel pivots | cyan cargo as a removable module; tow point front |
| Bastion | Structure, Anchor | no | 3,000 | none | |
| Muster Yard | Structure | no | 3,000 | none | |
| Stables | Structure | no | 3,000 | none | |
| Gun Foundry | Structure | no | 3,000 | none | |
| Depot | Structure | yes | 3,000 | none | wagon gate must clear the wagon; linked indicator separate |
| Watchtower | Structure | no | 3,000 | none | |
| Signal Mast | Structure | no | 3,000 | none | |
| Trench, stakes | Fieldworks | no | 1,200 each | none | trench may stay procedural (it follows terrain) |

### Skein (M10)

| Asset | Kind | Sheet | Budget | Rig | Parts / notes |
| --- | --- | --- | --- | --- | --- |
| Threadling | Unit (48 per squad) | yes | 800, aim for 400 | six legs | squad of 48: the cheapest mesh in the game |
| Spitter | Unit | no | 800 | six legs, or Threadling variant | |
| Weaver | Unit | yes | 800 | four legs + two arms | three glands above the silhouette |
| Burrower | Unit | no | 800 | segmented body | |
| Knot | Unit, merged | no | 800 | heavy six legs | Plated, not Massive, so the 800 cap applies |
| Loom | Unit, Massive | no | 2,500 | colossus | |
| Driftspore | Unit, flying | no | 800 | float bob, no legs | |
| Heartknot | Structure, Anchor | yes | 3,000 | pulse (shader) | oval footprint, three ribs |
| Thornbed | Structure | no | 3,000 | none | |
| Deepwell | Structure | no | 3,000 | none | |

### Kilnborn (M11)

| Asset | Kind | Sheet | Budget | Rig | Parts / notes |
| --- | --- | --- | --- | --- | --- |
| Cinder | Unit, drone | no | 800 | hover | |
| Kilnguard | Unit, Massive armour | yes | 2,500 | headless humanoid | segmented plates across joints |
| Arbalest | Unit | no | 800 | construct biped or quadruped | lance |
| Glazier | Unit | yes | 800 | four legs + two clamps | Core socket |
| Crucible | Unit, Massive | no | 2,500 | siege walker | brace pose |
| Emberwake | Unit | no | 800 | fast walker | |
| Walking Foundry | Unit, Anchor, Massive | yes (deployed only) | 2,500 | six legs | packed form not designed yet: a second sheet or a rig pose |
| Core | Pickup prop | no | 200 | none | left on the ground for 60 s |

### Vagrant Courts (post-launch proposal)

| Asset | Kind | Sheet | Notes |
| --- | --- | --- | --- |
| Wayfinder | Unit | yes | humanoid; generate now only if cheap, as a pipeline test |
| Sashguard | Unit | yes | humanoid with buckler |
| Caravan | Unit, Anchor | yes | moving and stationary states |
| Rest of roster | | | not designed; out of scope |

### Shared

| Asset | Plan |
| --- | --- |
| Wellspring | Hyper3D, 3,000 triangles, needs a sheet; it is in every match |
| Squad standards, banners | stay procedural (they sway as cloth; one draw call) |
| Trees, rocks, grass | stay procedural (`src/render/decor`); optionally 2 or 3 Hyper3D rocks later |
| Shells, projectiles, effects | stay procedural |

**Totals for the three launch factions:** 22 units, 12 structures and fieldworks, 2 props/shared = 36
models (35 if the trench stays procedural), plus the Foundry's packed state and 3 Courts. **10 launch
models have sheets; 26 need one.**

## 3. Input per asset

| Situation | Input to Hyper3D | Why |
| --- | --- | --- |
| Has a sheet (13) | The four panels cropped to separate images, labelled with `image_label` (API) or uploaded in order (web): front `F`, side `R` or `L` (whichever the sheet shows), rear `B`, raised three-quarter `?`. Front image first, because Hyper3D uses the first image for materials. Plus a prompt (below). | Multi-view fixes the backside, which a single image has to guess. The Warden was made this way, and its shape was close. |
| No sheet yet (26) | First make a sheet in the same four-panel style; then as above. | Text-to-3D alone drifts from the art direction and is hard to review. A sheet is cheap to redo; a 3D redo is not. |
| Conflicting panels | Use the panel the sheet README names as the master (for example the Warden's rear shield) as the first image if it carries the material; otherwise front. Drop a panel that contradicts the master rather than sending both. | Hyper3D fuses views; contradictions become lumps. |
| Big structures | Front and raised panels matter most; add a top view crop if the footprint is unclear (Heartknot). Set a bounding box (`bbox_condition`) to the gameplay footprint. | Keeps the footprint the sim expects. |

Prompt template (under 1,024 characters, our own words only, never the name of another game or its
units): *"[Asset name], Hostfall [faction]. [Two lines from the sheet README: shapes and materials].
Single model, centred, neutral standing pose, arms slightly away from the body, no base, no ground, no
scenery. Team colour areas: [list]. Matte, readable at small size."*

## 4. Hyper3D settings

| Setting | Units | Structures | Why |
| --- | --- | --- | --- |
| Model | Gen-2.5 High (or the newest High tier) | Gen-2.5 High | Base cost is the same 0.5 credit as lower tiers; Extreme High doubles it with no gain at 800 triangles. |
| Mesh mode | Raw (triangles), quality medium | Raw, medium | It is only the bake source. Quad output is for artists editing in Blender, which we do not do. |
| Material | PBR, de-lighting on (`texture_delight`), 2K texture | same | Gives us albedo without painted shading. 4K or HighPack is wasted on a 512 to 1K game atlas. |
| Pose | T/A-pose on (`TAPose`) for humanoids | n/a | Clean arms and hands for weight transfer and baking. |
| Symmetry | `symmetric` for constructs and structures; `asymmetric` for Courts and Skein | | Removes one-side drift. |
| Rigging | On when the web offers it for humanoids (the Warden export arrived skinned); otherwise off | off | Its skin weights are the best source; without them the tool fits its own template rig (section 5, step 6). |
| Part separation (web BANG) | Try once on the Warden to split the shield | off | Costs extra; worth it only if it gives a clean shield and gun split. |
| Smart Low-Poly (web, Creator) | One trial on the Warden at about 1,500 triangles, compared against our decimation | off | It may give better hands and coat hem than meshoptimizer. If it wins, use it as the decimation source. |

Export: GLB, keep the skin when Hyper3D includes a rig (the Warden export had a 52-bone rig).

## 5. The pipeline in the repo

Generalise `tools/warden-bake/lofi.mjs` into **`tools/hyper3d/`**, driven by one JSON config per asset
in `assets-src/hyper3d/<faction>/<asset>.json`. The 140k-triangle downloads are too big for git; they go
in the project files folder or a release bucket, with their hash in the config.

```
tools/hyper3d/
  generate.mjs   (phase B with API only) submit, poll, download; writes the hash into the config
  crop.mjs       cuts a sheet into labelled panel images
  build.mjs      source GLB -> game GLB (steps 1 to 7 below)
  qa.mjs         checks and a contact sheet of renders
  rigs/          humanoid.json, hexapod.json, quadruped-clamp.json, wagon.json, walker.json, hover.json
```

Config fields: source path and hash, sheet path, budget split (for example `body:580, hand:47, foot:52`),
rigid parts (`shield: box`, `wheel: cylinder x4`), rig template, team-mask colour rules, texel density.

Steps in `build.mjs`:

1. **Normalise.** Scale to the sheet's stated height, face +z, feet on y = 0, centre of footprint at the
   origin.
2. **Split.** Cut hands, feet and rigid parts by bone or by box; each gets its own triangle budget. Built
   rigid parts (the v16 shield box) replace fused ones when the fused part decimates badly.
3. **Decimate** with meshoptimizer to the budget, then L1 (150) from L0.
4. **Unwrap and bake** with xatlas and the ray bake already in `lofi.mjs`: normal, occlusion, and
   **albedo from Hyper3D's own texture**. Sheet projection stays as an option for untextured sources.
5. **Team mask and material class** (cloth, metal, glaze, glow) from colour rules in the config, painted
   into the mask atlas (docs/06 section 1.6).
6. **Rig.** Humanoids with a skin in the export: transfer skin weights from Hyper3D's 52-bone rig to
   the low mesh by nearest surface point, max 4 influences, then retarget the shared humanoid clips by
   bone name. Humanoids exported without a skin: fit the tool's own humanoid template
   (`rigs/humanoid.json`, same bone names) to landmarks found on the T-posed mesh (crown, wrists,
   ankles, crotch, shoulders) or given in the config, then generate weights by distance to bone with
   smoothing; with Business, the Hyper3D rigging API (0.5 credit) is an alternative source of weights. Others: place
   the template rig's joints from named landmarks in the config, then weight by distance to bone.
7. **Clips and output.** Bake idle, walk, attack and die (16 frames each at 12 fps) into the vertex
   animation texture through the existing `src/render/units/vat.ts` path, render the L2 impostor, write
   KTX2 textures into the faction atlas, and add the asset to the unit manifest. Clips are generated in
   code per rig template, as the procedural clips are today, until hand-authored motion is in scope.

QA checks in `qa.mjs` (CI fails on the first four):

- Triangle count at L0 and L1 within budget; one material; at most 4 bone influences.
- Flat-fallback texels under 10% (the Warden is at about 20% with sheet projection).
- Team mask covers at least 30% of the projected silhouette (existing test in `teamCoverage`).
- Footprint and height within 5% of the config; structures match the sim footprint.
- A contact sheet: Hyper3D source, L0 and L1, front, side, rear, raised, beside the sheet panels, plus
  the 4 clips at frame 0, 8 and 15, and the silhouette with team colour removed (docs/06 section 1.11).
  The product owner approves from this image and the unit lab.
- Bench: `clash` with the new asset stays within the docs/04 budgets (reported, as today).

Every asset appears in `/unit-lab/` as a rotatable version before it replaces anything in the game,
which matches the product owner's ask to see everything first.

## 6. Who runs the generations

| | Option 1: by hand on Creator (current plan) | Option 2: Business for one month, API |
| --- | --- | --- |
| Cost | $30 per month already paid; "about 60 models" per month covers about 47 runs | $120 for the month (or $96 a month billed yearly), "about 416 models"; downgrade after |
| API | none on Creator | full API, 120 requests per minute |
| Product owner's time | crop and upload four images, paste the prompt, pick a seed, download: about 5 to 8 minutes per run, about 5 to 6 hours for 47 runs | add one API key as an environment secret, allow `api.hyper3d.com` in the network policy, approve spend; then review only |
| Repeatability | redoing a model after a sheet change means another manual run | `generate.mjs` re-runs any asset from its config |
| Rigging API | not available | 0.5 credit per rig, optional |
| Licence | "Unlimited export and any use" (pricing page) | same, plus "Commercial license included" |

Credits: Gen-2.5 base is 0.5 credit per generation; Extreme High adds 0.5; extreme-high textures add
2.0; rigging is 0.5. Direct credits cost $1.50 each. Downloads, status and balance checks are free.

**Recommendation:** Option 1 for phase A (3 lock-in models). For phase B, Option 2 if the product owner
values 5 to 6 hours of their time over about $90; otherwise Option 1 works, just slower. Either way, the build
threads do everything after the download.

## 7. Batches and order

Order follows what is in the game now (Compact), then the build plan (Skein in M10, Kilnborn in M11).

| Batch | Assets | Purpose | Gate to pass |
| --- | --- | --- | --- |
| A, lock-in | Warden (regenerate with texture and T-pose), Depot, Convoy wagon | The sheet README's suggested trio: one humanoid, one structure, one rigged vehicle. Fixes the settings and builds `tools/hyper3d`. | Product owner approves all three in the unit lab, rigged and animated in the game at 5,000 soldiers. |
| B, Compact | Fusilier, Sapper, Ensign, Outrider, Field Battery, Bulwark, then the 6 other structures and fieldworks, Wellspring | Finish the faction that ships first. Sheets for 14 of these first. | Silhouette rule passes for the Compact. |
| C, Skein | Threadling, Weaver, Heartknot (sheets exist), then Spitter, Burrower, Knot, Loom, Driftspore, Thornbed, Deepwell | Runs ahead of M10. | Threadling at 48 per squad in `clash` within budget. |
| D, Kilnborn | Kilnguard, Glazier, Foundry (sheets exist), then Cinder, Arbalest, Crucible, Emberwake, Core, Foundry packed state | Runs ahead of M11. | Foundry deploy and pack poses read clearly. |
| E, Courts | Wayfinder, Sashguard, Caravan | Post-launch; only after D. | |

Within each batch, assets with sheets go first so generation and sheet-making overlap.

## 8. Cost and time

| Item | Estimate |
| --- | --- |
| Generations | 39 models x about 1.2 runs (redos) = about 47 runs x 0.5 credit = about 24 credits. If half need a second variant, about 35. Worst case with Extreme High everywhere, about 75. |
| Money | Covered by Creator over one to two months ($30 to $60), or $120 for one Business month. No extra direct credits expected. |
| Product owner's time, sheets | 26 new sheets; at about 10 minutes each including redos, about 4.5 hours, the biggest single cost. |
| Product owner's time, generation | Option 1 about 5 to 6 hours; Option 2 about 30 minutes to set up. |
| Product owner's time, approvals | about 2 minutes per asset in the unit lab, about 1.5 hours total. |
| Build threads | Batch A: 2 to 3 PRs (tool, Warden, Depot plus Convoy), a few days. Each later asset: about one PR per 3 to 4 assets, mostly config and QA. |

## 9. What needs the product owner's hands

1. **Approve this plan**, the 3,000-triangle structure budget, and the choice between Option 1 and 2.
   Units keep the docs/06 caps: 2,500 only for Massive units (Bulwark, Loom, Crucible, Kilnguard,
   Foundry); everything else, including the Field Battery and Knot, stays at 800 unless a separate
   budget change is approved.
2. **Make the missing sheets** (26) the same way the first 13 were made, or approve sheets the
   art thread drafts. Approve each sheet before it goes to Hyper3D.
3. **Run batch A by hand** on Creator: Warden (textured, T-pose), Depot, Convoy wagon, with the crops
   and prompts we prepare; drop the GLBs in the project files. Also one Smart Low-Poly trial of the
   Warden.
4. **If Option 2:** upgrade to Business, create an API key, add it as an environment secret (never in
   the repo), and allow `api.hyper3d.com` in the environment's network policy.
5. **Approve each asset** in the unit lab before it enters the game.
6. **Licence:** confirm Hyper3D's terms of use still allow game use when the plan changes; each model
   gets a row in `docs/asset-licences.md` as today.

## 10. Risks

- **Small, many-legged creatures** (Threadling, Weaver) are where image-to-3D is weakest. Fallback: a
  procedural body with Hyper3D detail baked onto it, as revision 10 did for the Warden.
- **Decimation of thin cloth** (coat hems, Courts mantles): give cloth its own budget or a built part.
- **Generated textures carry baked light** even with de-lighting; the existing de-shade step stays on.
- **Six-leg and walker motion** from code clips may look mechanical until motion is in scope.
- **Price and terms change**: figures were read on 2026-11-29 and are estimates.

## Sources

- Hyper3D pricing: https://hyper3d.ai/pricing
- Gen-2.5 API: https://docs.hyper3d.ai/en/api-specification/rodin-gen2-5
- Gen-2 API: https://docs.hyper3d.ai/en/api-specification/rodin-gen2
- Rigging API: https://docs.hyper3d.ai/en/api-specification/rigging
- Credits per generation: https://hyper3d.ai/help/articles/how-many-credits-does-each-hyper3d-generation-cost
