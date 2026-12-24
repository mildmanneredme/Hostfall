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
