# A-T5: soldier recipes v2

Shots are `npm run shots` on software GL (emulated; same pixels as a GPU up to filtering, timings are not device timings). `close-medium-<faction>.jpg` is each faction at Close zoom in team colour; `close-medium-<faction>-neutral.jpg` is the same view with every team drawn in one grey (`--neutral`, bench `neutral=1`), which is the silhouette check from the art doc. `battle-*` and `theatre-*` mix two factions to show the impostor and L1 ranges.

## What it is
- **Procedural kit** (`render/units/kit.ts`): lathed surfaces (capsules, tubes, cones, ellipsoids, optional deterministic displacement) and faceted boxes, each vertex carrying an authored sRGB colour, a team mask and a material class (cloth, metal, glaze, glow). A `Rig` bakes the parts through the same clip evaluation the placeholder used (`bakeClips`), so the output is an ordinary `UnitAsset` with `colours` and `surf` added.
- **Recipes** (`render/units/recipes.ts`): Compact (upright, plumed caps, long weapons, team-coloured coats), Skein (low and curled, wet teal-black glaze shell, team-coloured dorsal plate and spines, glowing nodes and sacs), Kilnborn (big glazed wedge torsos on thick legs, tiny heads, oversized fists, brass and furnace glow). Four roles each (rifle, shield, skirmisher, crew), L0 and L1, plus a shadow proxy. 12 unit types, ids `faction * 4 + role` (the `march` scenario still uses 0 to 3, Compact).
- **One PBR unit shader**: `aColour` and `aSurf` attributes; albedo is the colour mixed towards the owner's team colour by the mask (a team part's authored colour carries only shading), a small per-soldier tint jitter from the animation seed, roughness, metalness and emissive from the material class. The depth twin, the impostor bake and the L2 atlas use the same functions, so the three levels light alike. Still one draw call per unit type per level.
- **Impostors** are baked from L1 with the per-vertex mask, so the team mask layer now follows the recipe instead of a height ramp.
- **Shadow pass**: L0 soldiers cast from the L1 mesh at full frame rate, L1 soldiers from a 30-triangle body proxy on the same rig and clips (a third of the shadow triangles each). The unit cull margin is tighter at L0 (8% of the view instead of 25%), because every extra L0 soldier costs a detailed mesh twice.
- **Bench**: `factions=skein,kilnborn` picks each army's faction in `clash`, `pan` and `vista` (one name serves both), `neutral=1` removes team colour; `npm run shots` takes `--factions`, `--neutral`, `--name`.

## Triangle budgets (tests in `recipes.test.ts`)
| | Art doc cap | What the test enforces | Built |
| --- | --- | --- | --- |
| L0 | 800 | 300 | 228 to 280 |
| L1 | 150 | 80 | 64 to 80 |
| Shadow proxy | n/a | 40 | about 30 |

The caps are lower than the art doc's because the scene budget (Medium `pan` under 600k triangles with the shadow pass, 10,000 soldiers) binds first: the L0/L1 boundary draws a couple of thousand whole squads. At the doc caps this would not fit, so detail went into shapes, colour and material, not triangles. Also tested: every clip within 16 frames, finite data, unit normals, outward winding on every triangle, and the team mask covering at least 30% of the silhouette from the game camera (55 degree pitch, a software rasteriser in `teamCoverage.testutil.ts`) at all eight headings for every recipe at L0 and L1.

## Numbers (emulated, software GL, about 20% noise; triangles are exact)
| Scene | Calls | Triangles (max) |
| --- | --- | --- |
| pan Medium, Compact (the e2e budget scene) | 19 | 574k |
| pan Medium, Skein both | 19 | 584k |
| pan Medium, Kilnborn both | 19 | 481k |
| pan Low, Kilnborn v Skein | 18 | 166k |
| clash Medium Close (1,000 L0 soldiers, Kilnborn both) | 13 | 415k |
| clash Medium fit (Kilnborn v Skein) | 18 | 86k |
| clash Low Battle (impostors) | 12 to 16 | 39k |

The Medium pan budget (600k) is held with 3 to 4% margin at its worst frame, an L1 frame. The sweep is timed, so which frames land at the peak varies between runs; with more frames per run the peak was 574k to 584k. Entry bundle 184 KB gzipped (budget 250 KB). Time to first drawn frame on software GL, including baking 12 impostor atlases: about 2.6 s on Low and Medium.

## Not done / needs a device
- Real-device timings: 12 atlas bakes and 36 shader permutations at load were only timed on software GL.
- The Skein banner crest (faction-specific standards) still needs the faction per squad in the snapshot; every squad flies the cloth banner.
- Hands, belts and finer kit are L0-only, and several are trimmed to hold the budget; a tighter margin on Medium pan should be revisited if more scenery lands.
- Faction looks are first passes by eye from the silhouette shots; roles are not yet tied to sim stats (the sim only carries a type number).
