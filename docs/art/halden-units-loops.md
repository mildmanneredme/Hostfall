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
