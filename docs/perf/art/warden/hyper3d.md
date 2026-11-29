# Hyper3D Warden (AI-generated mesh), evaluation

Source: a zip from the product owner with `base.glb` (12.0 MB) and `base.obj` (15.0 MB), generated
from the Warden sheet. Not committed in full; the lab carries a static simplified copy.

## What the export contains

| Item | Value |
| --- | --- |
| Triangles | 140,000 (one mesh, one material) |
| Vertices | 142,589 in the glb (UV and normal seams split), 69,970 positions in the obj |
| Height | 1.895 m |
| Textures | None. No images in the glb, no `.mtl` or image in the obj. The material is flat grey (base colour 0.5, metallic 0.05, roughness 0.4) |
| UVs | Present (78,114 in the obj), so a texture could be baked onto them |
| Vertex colours | None |
| Rig | 52-bone humanoid armature (hips, spine, neck, head, limbs, fingers and thumbs), skinned with 8 influences per vertex |
| Animation | One clip, 32 keys over 1.03 s |
| Shield | Fused into the body mesh (not a separate part) |

## Lab copy

`src/devtools/assets/hyper3d-warden-lab.glb`: welded, quadric-simplified to 34,994 triangles,
skin, animation, UVs and normals stripped (normals recomputed on load), 487 KB. Static, grey
standard material, so it shows shape only. Select "Hyper3D (AI mesh, untextured)" under Version in
`/unit-lab/?v=10`.

## Reading

Shaping is much closer to the sheet than any procedural pass: quilted coat channels, yoke with
roundels, pouch and straps, greaves with buckles, helmet brim and face, the rear shield with its frame.
Its weaknesses are the missing colour and the budget, not the form.
