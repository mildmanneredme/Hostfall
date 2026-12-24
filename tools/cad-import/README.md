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

### Visibility-aware projection (pass 5)

Add `"visibility": true` to the projection config to keep the sheet off surfaces it does not show. A triangle takes a panel
only if it faces that panel and is not hidden (an orthographic depth map per panel, seven samples per triangle). Tops,
undersides and hidden faces read from material swatches instead: `add-swatches.py sheet.jpg out.jpg config.json` appends a
strip of 128 px cells sampled from rectangles of the sheet (`"swatches": {"material": [x, y, w, h]}`), and
`project-sheet.mjs` maps them planar, identical for every triangle of a material. Set `"baseH"` to the original sheet height.
