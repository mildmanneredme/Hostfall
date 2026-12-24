# Halden units: refinement loops (lab v48 to v53)

Lab only, nothing here runs in a match. Branch `claude/project-thread-wrocju`, stacked on the Halden units branch of draft PR 116.

## Method that worked (Outrider, Warden)

Trace the sheet, do not guess. For each body region, read its side outline off the sheet's side panel (pixels to millimetres with
the panel's `sx`, ground at `gy`) and its width off the front panel, then make a prism: a polygon sketched on `yz(x)` and extruded to
that width (generators: `art-src/cad/halden-outrider/` `gen.py` is in the thread notes, `art-src/cad/halden-warden/gen_from_sheet.py`).
The silhouette then matches the sheet from the side as well as from the front, which a stack of front-view boxes cannot do. The sheet is
projected on the result with `project-sheet.mjs` as before. Remember the panel direction: with the model facing -Y in CAD, a side
panel whose figure faces right needs `"dir": 1`; one whose figure faces left needs `-1`. `build.mjs` got `"rotZ180": true` for CAD
models that were drawn facing +Y.

## Rigs

- `rig-split.mjs` now also reads a creature-v1 spec (`bones`: parent, pivot, motion; rules may add `part` to match a CAD part by
  name). Use it when one CAD material covers several bones and the cut can be made by position and part.
- Bulwark: a walker, not a human walk. Seven bones (body, then thigh, shin, foot per side) with `hang` legs, and `seg: 2` in
  `creatureRig.ts`, a foot that counter-rotates so the sole stays level. Knee and ankle blocks are separate CAD parts so the joints stay
  covered while they bend, and the hip block belongs to the thigh bone and sits inside the hull.

## Field Battery

3D Builds will not model a gun, so the Field Battery (v53) is built with the game's own kit: `src/render/units/procedural/fieldBattery.ts`
(wheels, spokes, carriage, barrel, canvas roll), exported for the lab by `tools/cad-import/export-kit-model.ts` (`npx tsx`). Static, vertex colours.
It is a first pass at the sheet's proportions, not a game recipe: the match renderer's recipes do not include it yet.

## Pass 4 to 6 (this thread): whole closed parts per bone

Position splitting was the cause of the shards in the die clip and the shearing legs: a mesh cut at a joint line leaves open planes that
show when the bone turns. The humanoids now use the `parts` option of `rig-split.mjs` (see `rigged-cad-parts.md`, "Whole CAD parts per bone"):
every bone is one closed CAD part, so nothing is cut. Generators: `art-src/cad/lib/bones.py` (shared: sheet pixels to millimetres,
prisms per bone, part files, `game-export.json`, rig-spec `parts` map) and `gen_bones.py` in `halden-warden`, `halden-fusilier`,
`halden-ensign`. Rules that made it work:

- Overlap the neighbours at every joint (sleeve down past the elbow, cuff up inside the sleeve, thigh up inside the hip block).
- Anything that hangs from the legs rides the leg bone: the Fusilier's and Ensign's coat skirt is two halves on the thighs, so it swings with
  the stride instead of shearing against it. Pouches on a thigh swing with it.
- Material swatches and flat colours are per material group (`"material"` in `game-export.json`, supported by `build.mjs`), not per part,
  because the swatch strip holds eight cells.
- Outrider: `gen_legs.py` writes each leg segment and hoof as its own part (upper and lower overlap by about 100 mm) and moves the
  hind pivots to the hip and hock; `rig-spec.json` maps them with `parts`. Creature body motion takes `dieRoll` (already in creature-v1) and `sink` for the die clip
  (the horse rolls onto its side).
- Bulwark: only the walk numbers changed (swing 0.5, lift 0.6, knee 0.9, more bob).
- Pipeline per unit (not committed, three commands): export each part as STL with the 3D Builds CLI (`--stl X.stl --body name`), then
  `build.mjs`, `prep-sheet.py`, `add-swatches.py`, `project-sheet.mjs`, `rig-split.mjs` as in the README.
