# cad-import

Offline tool that turns 3D Builds (CAD) exports into a game-ready GLB. Not part of the game build.

```
cd tools/cad-import && npm install
# export each material part from 3D Builds as binary STL (mm, Z up), then:
node build.mjs art-src/cad/halden-depot/game-export.json out/depot.glb
```

Per part it welds, simplifies to the triangle target (meshoptimizer), splits normals at the crease angle,
converts mm/Z-up to metres/Y-up and writes one PBR material per part. The CAD sources are in
`art-src/cad/<model>/` (Partdown files); the live design is a 3D Builds artifact.

Limits found on the Depot: CAD output has flat colours only, so stone, wood and plate detail still needs a
baked albedo/normal pass. CAD tessellates curves very finely (a finial came out at 42,000 triangles), so the
triangle target matters. STL export is per part in the part's own axes; the config's `lift` re-places a part.

## Projecting a reference sheet (project-sheet.mjs)

`python3 prep-sheet.py sheet.jpg prepared.jpg` removes the ground line and spreads the figure's edge colours into the background.
`node project-sheet.mjs built.glb prepared.jpg out.glb` then gives every triangle a UV into the sheet's front, side or back panel,
so the mesh carries the drawn detail (face, leather, cloth). It replaces all materials with one, so team colour is baked in.
Panel scales are guesses tuned by eye; pass a config to change them. Seams and smearing show at low triangle counts.
