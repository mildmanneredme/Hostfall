# Rigged CAD creatures and structures (rig family `creature-v1`)

Status: first passes of all 11 Skein and neutral models, in the unit lab as versions v80 to v91, 2026-12-24. Lab only: nothing here
runs in a match, and nothing was inspected on a real device. The humanoid family is `humanoid-v1` (`rigged-cad-parts.md`);
this one covers everything else.

## Why a second rig family

`humanoid-v1` splits one mesh into bones by position, and reuses the Warden's motion code. Creatures have other leg counts, arms
that strike, floating bodies and pulsing organs, so the rule is different:

- **One CAD part per bone.** Each rigid piece is its own part in 3D Builds, exported as its own STL, so a bone owns exactly its
  triangles. No position guessing, and a leg that bends never drags body triangles.
- **Motion is data.** Every bone node carries a `motion` descriptor in its glTF extras; one driver (`src/devtools/creatureRig.ts`)
  plays idle, walk, attack and die on any creature from those descriptors. A new body plan is a new set of descriptors, not new code.

## Descriptors (`CreatureMotion`)

| kind | Fields | Plays |
| --- | --- | --- |
| `body` | `bob`, `roll`, `yaw`, `rear`, `lunge`, `hover` | root bone: bob and sway in the walk, rear up and lunge in the attack, settle in the die; `hover` floats it |
| `leg` | `side` (1 right, -1 left), `phase` 0..1, `seg` 0 upper / 1 lower, `front`, `swing`, `lift`, `knee`, `foot` | gait (tripod for six legs, diagonal pairs for four), front legs strike in the attack, all legs curl in the die; `foot` bones are planted on the floor |
| `arm` | `side`, `seg`, `strike` | feeler arms and claws: idle sway, counter-swing, strike, curl |
| `pulse` | `amp` | scales a bone about its pivot: glands, bladders, bulbs, crystals breathe; swell in the attack, deflate in the die |
| `sway` | `amp`, `lag`, `axis`, `droop` | tendrils, filaments, spines, fins; droop in the die |
| `static` | | no motion |

Leg frame: the model faces -z, +x is its right. A leg pointing out along +x swings forward with +yaw and lifts with +roll;
`side` mirrors both. Knee bones bend about the same axis against the lift, so a bent leg folds in.

## Files and tools

- `art-src/cad/skein-<model>/`: the Partdown sources (`*.part.txt`, `main.asm.txt`) and `rig-config.json` (bones, pivots,
  descriptors, per-part colour and triangle target). Each assembly part is one bone's mesh; leg parts are parameterised files
  used once per leg (`legup`, `leglo`, `knee`).
- `art-src/cad/skein/gen/`: the generator that wrote those sources (`skein_lib.py`, `<model>_model.py`, `build_model.sh`). The paths
  inside are those of the session that made them (`/home/user/cad`): they show the method, they are not a portable build.
- `tools/cad-import/rig-build.mjs config.json out.glb`: STLs to one rigged GLB, parts parented to their bones in bone-local space,
  simplified to each part's triangle target, lowest point on y = 0. Shares helpers with `build.mjs` through `mesh-utils.mjs`
  (copied, so `build.mjs` is untouched).
- Export one STL per part from the 3D Builds kernel: `cad <project> --stl out.stl --body <part>`.
- Lab: `src/devtools/skeinVersions.ts` lists the versions (start at v80 so they never clash with the other asset threads); the
  unit lab's version list now shows only real versions instead of every number up to the last.

## Shaping for joints

Rigid parts show a seam when a joint bends, so every joint is a closed form: each upper leg ends in a ball at the knee, the lower
leg starts with a ball of the same size at the same point, and a coloured capsule covers it. The Sapper's fused legs animated badly;
separate limbs with ball joints do not.

## What is known to fall short

Flat colours only (no sheet projection, no normal maps), so none of the sheets' surface detail (cracks, vein pattern, scales) is
there; the 3D Builds kernel makes clean organic blobs and slabs, not the sheets' fine carving. Everything is a first or second pass
and reads right at battle zoom, not close up. Triangle counts: see the table below against the L0 budget of 300 to 800 for units
(`docs/04-performance.md`) and the 3,000 structure budget Robert's art plan uses (not yet in the performance doc).

| Model | Rig | Tris | Notes |
| --- | --- | --- | --- |
| Threadling | hexapod | 896 | frill, mane and shell read well; carapace flatter than the sheet's pyramid |
| Spitter | hexapod | 806 | wedge body high at the rear, big bladders, lighter legs; nozzle is a blob, not the sheet funnel; 6 tris over |
| Knot | hexapod | 796 | within budget after trim; heavy trunk legs |
| Weaver | quad + 2 feeler arms | 804 | closest to its sheet; glands pulse |
| Burrower | quad + 2 claws | 820 | claws strike in the attack; plates overlap like the sheet |
| Loom | quad (pillars) | 776 | stocky root torso and antler fan; no lattice detail; folds and topples a little when it dies |
| Driftspore | floating | 550 | tips over and sinks when it dies (`dieRoll`) |
| Heartknot | static + pulse | 800 | bigger bulb, thicker arch and rim, glowing pool; still plain beside the sheet |
| Thornbed | static + sway | 608 | tall inward-curving horns, big gland; no leaf tangle detail |
| Deepwell | static + sway | 656 | three tiers, visible water rings, thorn lattice; much plainer than the sheet |
| Wellspring | static + pulse | 510 | slate ring and chunky crystals, open glowing pool |

Triangle counts are of the GLBs in the lab. The game bake has a 4,096-vertex limit per asset (non-indexed, so about 1,360
triangles): all fit.

## Sheet projection on creatures (trial, Threadling v91)

`tools/cad-import/project-rig.mjs rig.glb sheet.png out.glb config.json` flattens the rest pose, projects the turnaround sheet and copies the UVs back onto the bone meshes, so the rig is untouched. Tried on the Threadling with legs, knees, mane and core kept flat (`keep`). The texture stays on the shell and frill through walk and attack. Gain at battle zoom is small (frill veins, shell mottling); projected onto legs and mane it smeared, so those stay flat. Not rolled out to the other creatures.
