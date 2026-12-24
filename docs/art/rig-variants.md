# Rig variants for CAD models that are not humanoids

Status: first passes, lab only (unit lab v60 to v67), 2026-12-24. Nothing here runs in a match. Extends `humanoid-v1`
(`rigged-cad-parts.md`) with the same method: rigid parts, one per bone, moved by procedural motion.

## What is new

- `rig-split.mjs` accepts a `bones` list in `rig-spec.json` (`[name, parentName | null]`), a `rig` name and a `motion` block.
  Without `bones` it uses humanoid-v1 as before. The `motion` block is copied into the glTF scene extras.
- `src/devtools/cadRigVariants.ts` is the lab driver for every non-humanoid. It reads `motion` and plays four clips (idle, walk,
  attack, die). Axes are the game frame's (faces -z, +x right, +y up); a leg swings about x.
- `motion` (kind `walker`): `body`, `legs[] {upper, lower?, foot?, phase}` for a gait, `swing`, `knee`, `period`, `bob`, `pitch`,
  `hover`, and lists of bone oscillations for `idle` and `walk`, plus `attack` (one-shot, with `lunge`) and `die` (settle, sink, pitch, roll).
- `lay-flat.mjs` lays a model drawn standing up on the ground (the Core).

## Rigs

| Rig | Models | Bones |
| --- | --- | --- |
| `hexapod-v1` | Walking Foundry | `body`; `uLeg{L,R}{1,2,3}` and `lLeg...` (tripod gait) |
| `quadruped-v1` | Emberwake, Glazier | `body`, `finL/finR` (Emberwake) or `armL/armR` (Glazier); `uLeg{L,R}{F,B}`, `lLeg...` (diagonal trot) |
| `tilt-base-v1` | Crucible | `body`, `bowl` (tilts about x to pour), four `foot..` pads |
| `hover-v1` | Cinder | `body`, `finL`, `finR`, `finD`; hover bob, fins flutter |
| `humanoid-v1` | Kilnguard, Arbalest | as the spec; Arbalest has no arms and no lance |

The Core is a static pickup. Weapons are not modelled in 3D Builds: the Arbalest lance is left to the procedural kit on a socket bone
(not built yet). The Crucible is built as a kiln vessel in a cradle; the lob is only the bowl tipping.

## Lessons

- Bone assignment is by triangle centre, so keep a leg's slab clear of the body in x or z; a ring that crosses a leg joins that leg.
- Give each material its own CAD part (ceramic, iron, bronze, glow) and a swatch for it, so faces the sheet does not show read the right colour.
- Revolve and `extrude` with `draft:` give round and tapering shapes cheaply; slanted limbs are polygon slabs thickened along one axis.

## Status and triangle counts (2026-12-24, after two passes)

Budget: 800 triangles for a unit, about 3,000 for a structure (`docs/04-performance.md`). Counts are the non-indexed GLB triangles.

| Lab | Model | Triangles | Against budget | Passes | State |
| --- | --- | --- | --- | --- | --- |
| v60 | Kilnguard | 1,000 | over (heavy, squad of 4) | 2 | reads well; arms leave gaps when swung |
| v61 | Core | 232 | under | 2 | good for a pickup |
| v62 | Crucible | 1,120 | siege piece, over unit budget | 2 | reads well; bowl tips |
| v63 | Walking Foundry | 1,208 | under the structure budget | 3 | hull and furnace good; legs plain colour |
| v64 | Cinder | 504 | under | 2 | rough: dark eye, stretched side texture, tiny dorsal fin |
| v65 | Glazier | 866 | slightly over | 2 | fair; legs plain colour |
| v66 | Emberwake | 368 | under | 2 | weak: thin limbs, blocky body |
| v67 | Arbalest (no lance) | 656 | under | 1 | decent; no arms, lance not built |

Not yet done: more loops for every model (up to 10 allowed), a flatter low-triangle pass for crowd use, the lance and the Crucible shot from `src/render/units/kit.ts`.

## Third round (2026-12-24, thread "Refine Kilnborn models and animations")

Run on branch `claude/project-thread-m3x0pz` (stacked on PR 115). Pictures in `docs/art/kilnborn-passes/` (sheet on top, model below, walk/attack/die last).

| Lab | Model | Triangles | Passes | What changed, why it stopped |
| --- | --- | --- | --- | --- |
| v66 | Emberwake | 642 | 4 | Legs rebuilt as cream thighs plus dark shins with knee and hip discs, all flat colours (sheet projection streaked on slanted legs). Body still dumpy against the sheet; stopped, further gain needs a splayed-leg rig. |
| v64 | Cinder | 578 | 4 | Eye swatch pointed at the wrong sheet pixels; now an orange eye in a dark ring. Side panel switched off (`noSide`) because the sheet's side view is three-quarter; rust stripes are small plates. Dorsal fin enlarged. Stopped: fins still thin. |
| v63 | Walking Foundry | 1,208 | 4 | Legs a mid iron grey instead of near black. Pale streaks remain on the rear housing side. |
| v65 | Glazier | 806 | 3 | Legs mid iron; trimmed from 866 to 806. Arms remain thin sticks. |
| v60 | Kilnguard | 800 | 3 | Trimmed from 1,000 to 800; elbow barrels and shoulder balls added; gap at the elbow when raised is smaller, not gone. |
| v67 | Arbalest | 656 | 1 | Unchanged: no arms on the sheet (a bracket holds the lance); reads well. |
| v62, v61 | Crucible, Core | 1,120, 232 | untouched | Crucible is a siege piece, so it was left alone under the 3D Builds weapons rule; Core is fine as a pickup. |

The game's `src/render/units/kit.ts` is a generic loft and rig kit with no weapon or socket concept, so nothing covers the Arbalest lance yet; it stays off.

Tooling added: `project-sheet.mjs` `"noSide": true`; `add-swatches.py` accepts a solid `"#rrggbb"` swatch.

### Fourth round (same day)

Triangles now: Emberwake 622 (slimmer body, longer nose, wider stance), Cinder 578 (thicker fins), Glazier 806 (sturdy arms with shoulder and elbow joints and heavier jaws), Foundry 1,208 (rear housing no longer reads the side panel, `noSideMats`; the pale streak on the rear hull slope remains), Kilnguard 800 (larger elbow barrels; the raised arm still shows gaps and thin see-through planes in the attack clip, worth a closer look). Crucible not touched (weapons rule). Pictures: `docs/art/kilnborn-passes/*-pass4/5.jpg`.

### Fifth round

Emberwake 658 (more facets in the body outline, only marginally rounder). Kilnguard 800: a bone-boundary rework (moving the arm, knee and foot split heights so no part straddles a bone) left standing-pose gaps and was reverted; a thicker upper-arm bar was kept, and the attack clip still shows thin see-through planes at the shoulder. Likely cause is mesh simplification at 800 triangles thinning the slab, so it needs either more triangles or a rig-split that assigns whole CAD components to one bone. Foundry: switching the ceramic hull off the side panel (`noSideMats`) turned the whole side dark brown, so only the iron housing stays off it; the rear-slope streak remains.

### Kilnguard, whole-part-per-bone attempt

Tried the arm bone split at heights where no part straddles it, a smaller elbow barrel at the pivot and 900 triangles (a second try at a position split, the creature-v1 one-part-per-bone method of PR 117 was not ported). The standing pose opened a gap at each elbow and the attack clip still showed the thin planes, so the 800-triangle version stays. A real fix needs the sheet projection to keep material names through to `rig-split` so whole CAD parts can be assigned to bones.

Update: the whole-part split described in `rigged-cad-parts.md` ("Whole CAD parts per bone") later solved this for the Kilnguard arms.

Fix (found in review): the Kilnguard `parts` map had left and right swapped. `gen.py` names the negative-X pieces `uarmL`/`farmL`, but `frameYaw: 180` flips them to positive X, so they must go to the bones with the opposite side's pivots (`uarmL` to `uArmR`, and so on). With the old map each arm rotated about the far shoulder, which caused the detached forearm in the die clip and the low idle arm. Mesh bounds now centre on each bone pivot. A spec that maps whole parts must name the part by its side after `frameYaw`.
