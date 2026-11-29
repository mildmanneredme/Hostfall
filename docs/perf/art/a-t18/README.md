# A-T18: structure renderer

Draws the snapshot's structure section (`structCount`, `structX` ... `structBuild`) with one instanced
draw per distinct model: `bastion`, `muster`, `stables`, `foundry`, `depot`, `watchtower`, plus the
test `keep`, and a plain hall for any other mesh name. Models are procedural placeholders authored
for a footprint radius of 1 and scaled to each structure's footprint radius.

States are drawn, not decided: a structure under construction rises out of the ground behind a
scaffold of missing wall bands, damage darkens the walls (below about 60% HP), and the windows glow
and pulse while `StructureFlag.Producing` is set. Team colour comes from the owner on roofs and
cloth; the two seats are turned to face each other.

Each seat's start is a 26 m clearing in the scenery scatter (`clearings`, soft 10 m edge) so a base
is not buried in forest.

- `bastion-desk.jpg`: the sandbox's first seat at Battle zoom (software GL, emulated).
- `gallery-states.jpg`: every model in four states (finished, producing, damaged, half built)
  injected into the renderer, standing in forest.

## Not done / not verified

- `main.ts` wiring (Builder owns it): `stage.structures.setKinds(defs.structures.map((d) => ({ mesh: d.render.mesh, radius: d.radius / 256 })))` once per match, then `stage.structures.apply(reader)` after `stage.units.applySnapshot(...)`. Tested here with a temporary local patch.
- Structures do not cast into the sun shadow map yet and have no selection ring or health bar.
- Real-device cost is unmeasured; the added draw calls are at most one per distinct model in the match.
