# Rigged CAD parts: how a CAD model gets animation (spec `humanoid-v1`)

Status: proven on the Sapper in the unit lab (lab version "Sapper rigged"), 2026-12-24. Lab only: nothing here
runs in a match yet. It adds no rig tooling to the game; the game's own motion code does the animating.

## Idea

3D Builds makes geometry, not rigs. So a model is split into **rigid parts, one per bone**, and the game's existing
procedural motions (`wardenMotion` in `src/render/units/procedural/warden.ts`: idle, walk, attack, die) move the bones. The
bone names, order and parents are the Warden skeleton's, so one motion drives any humanoid:

`hips > spine > chest > head | shield | uArmL > fArmL | uArmR > fArmR`, and `hips > thighL > shinL > footL`, `thighR > shinR > footR`
(`shield` is a socket and may stay empty).

## Frame and units

Game frame: feet at y = 0, metres, facing -z, +x the unit's right. CAD exports face +z, so `rig-split.mjs` turns them 180 degrees
about y (`frameYaw`) and drops the lowest point to y = 0.

## Files per model (`art-src/cad/<model>/`)

- `rig-spec.json`: `pivots` (one joint position per bone, game frame, feet-relative metres), `rules` (first match wins; a rule is a
  bone plus ranges on `y`, `ax` = |x|, `x`, `z` of the triangle centre; `"sided": true` adds L for x < 0 or R for x >= 0), and a `default` bone.
- Built from the model's final GLB (after `project-sheet.mjs`): `node tools/cad-import/rig-split.mjs in.glb rig-spec.json out.glb`.

## Output glTF

One node per bone, nested like the skeleton, each node's translation = its pivot minus its parent's pivot; the mesh on a node is
in bone-local space (vertices minus pivot), non-indexed, one shared textured material. Scene extras: `{ rig: "humanoid-v1", height }`.
Triangles are never split between bones, so joints show a seam when bent: cut at a joint line that hides in a fold, a belt or a glove.

## Playing it

- Lab: set `rig: true` on the version in `src/devtools/unitLab.ts`; `cadRig.ts` finds the nodes by bone name, fills a `PoseBuffer` from
  `wardenMotion('carry')` each frame, applies it (Euler order YZX, matching `skeleton.ts`) and plants the lowest sole on the floor.
  The Motion buttons play idle, walk, attack and die.
- Game (not built yet): the same nodes become `Rig` roles (bone name per vertex) and go through `bakeSkeleton` into a vertex animation
  texture like the Warden. Open: the baked sheet texture needs the textured unit material path (lab versions use a plain textured
  material); 4,096-vertex limit per asset (a 906-triangle non-indexed model is 2,718 vertices).

## Limits and rules

- Humanoid-only: two arms, two legs, a head. Quadrupeds, six-legged creatures and walkers need their own rig spec (same method, a
  different bone list and motion).
- Rigid binding means no bending skin: shape the CAD so joints sit where parts overlap or fold (sleeves, belts, boots).
- Arms must hang clear of the body in the CAD pose, or the swing clips through it.
- Weapons and similar props are not modelled by the 3D Builds tool. Where a sheet shows one, the model is made without it and the prop
  comes from the game's own procedural kit (`src/render/units/kit.ts`) as a separate part on a socket bone.

## Whole CAD parts per bone (`"parts"` in the rig spec)

Added 2026-12-24 (Kilnguard). Position rules split one mesh by triangle centre, so a CAD part that straddles a joint is cut in two and
shows thin see-through planes when the joint bends. To avoid it, export the pieces that must move together as separate CAD parts
(separate `parts` entries in `export.json`, each its own STL), then name them in the rig spec:

```json
"parts": { "uarmL": "uArmL", "uarmR": "uArmR", "farmL": "fArmL", "farmR": "fArmR" }
```

- The key is the part's `name` in `export.json`. `build.mjs` makes one mesh per part with that name, `project-sheet.mjs` keeps the mesh
  and only swaps the material (so the sheet texture is still projected), and `rig-split.mjs` sends every triangle of a listed part to the
  named bone. Parts not listed still use `rules`, so existing models and their specs are unchanged (the default).
- Give each limb a closed shape of its own: a ball at the joint end of the upper part and a barrel or ball on the lower part, sized
  to overlap at the pivot. Spend the triangle budget per part (`tris` in `export.json`); the Kilnguard uses 440 for the body and 90 per arm piece.
- Proved on the Kilnguard (`art-src/cad/kilnborn-kilnguard`, picture `docs/art/kilnborn-passes/kilnguard-pass7-whole-parts.jpg`): the raised
  arm is one solid piece in the attack clip, with no see-through planes. Still rough: the arm hangs a little low in the idle pose, and the die
  clip throws the forearm clear of the body.
- Candidates: the Bulwark (gaps between hull and legs), and any textured character built with this pipeline.
