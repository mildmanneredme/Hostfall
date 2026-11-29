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

## Revision 10: the bake onto the game mesh

`tools/warden-bake` turns the export into maps for the 780-triangle game mesh (revision 9 geometry).
Lab only (`/unit-lab/?v=10`); the game still uses its own revision.

1. `export-low.mjs`: writes the revision 9 rest geometry to JSON.
2. `unwrap.mjs`: xatlas gives it one non-overlapping UV atlas, 1131 x 1124 (about 350 texels per metre).
   Seam vertices are duplicated, so 752 vertices become 986; triangles and shape do not change.
   `emit-unwrap.mjs` writes that as `src/devtools/wardenUnwrap.ts`.
3. `align-hi.mjs`: the export stands in an A-pose and faces +z. It is turned half a turn and re-posed
   part by part (arms and legs by bone segment, torso, head and shield by bounding box) so that it
   lies on the game mesh's rest pose.
4. `bake.mjs`: for every texel, finds the outermost surface of the matching Hyper3D part along the game
   mesh's normal (a 5 cm cage), and stores its tangent-space normal (red, green), ambient occlusion
   (blue, 12 rays within 12 cm) and colour. Colour is not in the export, so it is projected from the
   approved sheet (front, back and right panels, hidden surfaces skipped, the left side mirrored from the
   right). Texels where the Hyper3D normal disagrees with the game normal by more than 50 degrees are
   left flat.
5. The lab's unit shader samples both maps (a variant of the L0 detail path). Team-mask parts keep the
   team colour.

Known weaknesses, all visible in the lab:
- About a third of the texels are flat, mostly hidden faces (the inside of the shield box, the underside
  of the coat), but also some visible limb and coat areas where the two meshes do not line up.
- The colour carries the sheet's own shading and some smearing where views blend; limbs are the worst.
- The game mesh's silhouette is unchanged: boxy yoke, round-section limbs, mitten hands.
- The maps are 1.1 MB for one unit; a game version would need texture compression and an atlas shared
  between the three LODs.
- No frame-time or device data: emulated screenshots only.

Bounding boxes (metres, game rest pose, x y z min then max) used by `align-hi.mjs` for `FIT`:
`{"torso":[[-0.272,0.635,-0.197],[0.272,1.61,0.157]],"head":[[-0.118,1.57,-0.19],[0.118,1.833,0.09]],"shield":[[-0.29,0.64,0.115],[0.29,1.59,0.313]]}`


## Low-fi Warden straight from the Hyper3D mesh (lab version 12)

The product owner dropped the procedural mesh as a base ("its not good enough"), so this version starts
from the Hyper3D export itself. It is the lab's default (`/unit-lab/?v=12`). Lab only, static, no rig.

`tools/warden-bake/lofi.mjs` does everything in one run (about 40 s):

1. Weld the 140,000-triangle export (UVs and skin dropped) and give it smooth normals.
2. Project colour onto its vertices from the approved sheet (front, back, right panels; hidden surfaces
   skipped; left mirrored from the right), as in the v10 bake.
3. Decimate with meshoptimizer (`Regularize`, `Prune`) to 788 triangles, then drop 5 sliver triangles
   (longest edge squared over twice the area above 8) that read as spikes. Result: **783 triangles,
   389 vertices (854 after UV seams)**, the export's own A-pose and proportions.
4. xatlas unwraps it into one atlas, 1061 x 1023 (360 texels per metre).
5. For every texel, cast a ray along the low normal from a 6 cm cage onto the full mesh. The hit gives the
   tangent-space normal (glTF convention), ambient occlusion (16 rays within 15 cm) and albedo.
   Texels where the two normals disagree by more than 70 degrees stay flat (19% of texels, mostly
   hidden faces).
6. One GLB with a standard material: albedo (JPEG, 286 KB), normal (PNG, 1.3 MB), occlusion (PNG, 167 KB).
   File size 1.8 MB in `src/devtools/assets/warden-lofi.glb`.

Check: rivets, seams, buckles and the shield's sun emblem match the 140k mesh under the same light
(flat-shaded full mesh next to the low-fi one, same normal direction). The silhouette is the original
design's, not the game rig's.

Known weaknesses, all visible in the lab:
- Hands and finger tips collapse into thin wedges; one wedge is still visible on the left hand.
- The coat hem and shield edge are ragged where thin cloth was decimated.
- Colour carries the sheet's own shading, and is smeared on limbs and where views blend.
- Static A-pose mesh. Using it in the game needs a rig that drives the four clips (idle, walk, attack,
  die) and the game's vertex-animation texture, which this version does not have.
- 1.8 MB of textures for one unit; a game version needs compressed textures and one atlas shared across
  LODs.
- Rendered with a standard glTF material, not the instanced unit shader. No frame-time or device data:
  emulated screenshots only.

![Hyper3D mesh (top) and the low-fi version (bottom): front, side, rear, raised](lofi-compare-grid.png)


## Cleaner low-fi (lab version 13)

The product owner asked for a cleaner pass on version 12. It is the lab's default (`/unit-lab/?v=13`),
still static and lab only, built by the same `lofi.mjs` with more options. **784 triangles** (v12: 783),
**508 KB** for the whole GLB (v12: 1.8 MB).

| Flaw in v12 | What changed |
| --- | --- |
| Hands collapse into wedges | Each hand is cut out by its skin bones (`Hand*`, plus 2 cm of cuff so the decimated borders overlap) and decimated on its own 50-triangle budget. They are now fists with fingers. |
| Ragged shield edge, gaps in the plate | The shield (everything behind z = -0.175) is decimated on its own 100-triangle budget and is not sliver-filtered, because on a plate long thin triangles are real. Vertices split where faces meet at more than 50 degrees (`--crease 50`), so the box keeps its edges. |
| Colour carries the sheet's shading | Per hi-res vertex: contact shadows are divided out by a 12-ray occlusion; the sheet's directional light is fitted (luminance ~ a + b . normal over all vertices) and divided out; the brightest 10% of luminance (glints) is folded back; colour is then smoothed over the mesh with an edge-preserving filter (3 passes), and views blend by cos^6 instead of cos^2 so panels smear less. |
| 1.8 MB of textures | Albedo, normal and occlusion are WebP (`EXT_texture_webp`), and occlusion is baked at 512 px instead of full size: 166 KB, 249 KB and 42 KB. |

Budget split: body 587, shield 99, each hand 49. Command:

```
node lofi.mjs --hi hyper3d.glb --sheet ../../docs/art/faction-turnarounds/halden-wardens.png --out out/ \
  --flags Regularize,Prune --sliver 8 --tpu 360 --crease 50 --viewpow 6 --smooth 3 --webp 1 --aosize 512 \
  --split body:590,shield:100,hand:50 --deshade 1 --aogamma 0.5 --highlights 0.9
```

Still not right:
- Finger tips still end in points on both hands at 49 triangles each.
- The coat hem and the soles of the boots are ragged. The body has about 590 triangles for a whole coat,
  legs and head, and the hem is thin cloth.
- The colour is calmer but still comes from an AI-painted sheet, so it is only as good as the sheet, and
  about 20% of texels are flat fallback.
- The de-shading fit is global: it treats every material as spread evenly across all facings, which is
  approximately true but not exact.
- The atlas is about 45% empty between many small charts. A better pack would allow a smaller map.
- Still a static A-pose mesh in a standard material; no frame-time or device data (emulated screenshots).

![Version 12 (top) and version 13 (bottom): front, side, rear, raised](lofi-clean-compare.png)


## Three cleanup cycles (lab versions 14, 15 and 16)

The product owner asked for three more cleanup passes, starting with the shield on the back. Each is its
own lab version so they can be compared (`/unit-lab/?v=14`, `15`, `16`; 16 is the default). All are 795
triangles or fewer, static and lab only. Screenshots: `docs/perf/art/warden/cleanup-compare.png`.

Common options (see `tools/warden-bake/README.md` for the command): `--flags Regularize,Prune --sliver 8
--viewpow 6 --smooth 3 --deshade 1 --aogamma 0.5 --highlights 0.9 --crease 40 --webp 1 --aosize 512`.

| Version | Target | What changed | Triangles, GLB |
| --- | --- | --- | --- |
| 14, cycle 1 | The shield on the back | The decimated, fused shield is replaced by a built part: a bevelled box fitted to the shield's extents in the Hyper3D mesh (18 triangles, `--shield box`, bevel 2.5 cm). Frame, centre bar, boss, rivets and the sun emblem come from the bake. Every triangle that touched the shield is dropped from the body, and the 90 triangles it used to cost go to the body (680). Tex density 360 per metre. | 794, 537 KB |
| 15, cycle 2 | Pale streaks on hem, boots and inner faces; boots and soles | Surfaces no sheet view reaches used to get one flat grey, which showed as pale streaks. They now take the colour of their nearest seen neighbours, grown across the mesh (`--fill 1`). Feet get their own budget like hands (`foot:52`, bones `*Foot*`, `*ToeBase*`, 2 cm overlap), so boots read as boots with soles. | 795, 536 KB |
| 16, cycle 3 | Smear on slanted surfaces, soft detail | Sheet pixels seen at a grazing angle are stretched over the surface; projection now needs `cos >= 0.35` (`--mincos 0.35`) and `--fill` covers the rest. Texel density rises to 440 per metre (1275 x 1286 atlas). | 795, 631 KB |

Budgets: v14 body 678, shield 18, hands 2 x 49; v15 and v16 body 580, shield 18, hands 2 x 47, feet 52 + 51.

Still not right:
- Finger tips end in points; fists are otherwise fine.
- The coat hem is thin cloth and still ragged at its lower edge, and the body has only about 580 triangles
  for coat, legs and head. The head and face are faceted.
- Texels at silhouette edges can still pick up a neighbouring surface (outermost-hit ray bake).
- The built shield is a plain bevelled plate: its frame and boss are only in the normal map, so the
  silhouette from the side shows no raised rim.
- The no-flag defaults of `lofi.mjs` are close to, but not exactly, what built version 12: the mirror and
  grey-fallback thresholds in the colour projection changed (`best < 0.23` instead of `wsum < 0.05`, and
  `wsum < 1e-6` instead of `wsum < 0.02`). The committed v12 GLB is unchanged.
- Static A-pose mesh in a standard glTF material; no frame-time or device data (emulated screenshots).

![Version 13 above, version 16 below: front, side, rear, raised](cleanup-compare.png)
