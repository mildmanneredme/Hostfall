# Procedural Halden Warden: comparison and numbers

Plan and decisions: [procedural-unit-plan.md](../../../art/procedural-unit-plan.md). Live page:
`/unit-lab/` (`?view=front|side|rear|raised|turntable&clip=idle|walk|attack|die&stance=carry|brace&team=sheet|readable&lod=0|1&crowd=1..10000`).

All pictures and counts here come from headless Chromium with software GL (SwiftShader) in a
cloud container. They are good for what is drawn, not for timing. No frame times are claimed;
real phone and desktop numbers need the product owner's run list.

![Reference sheet over the live unit, four views](warden-compare-four-views.png)

| Image | What it shows |
| --- | --- |
| `warden-compare-four-views.png` | Sheet panels (top) over the unit in the same four views |
| `warden-{front,side,rear,raised}.png` | The lab page, sheet beside live render |
| `warden-{walk,attack,die}-side.png` | Clips mid-way |
| `warden-brace-{front,side,attack}.png` | Shield braced in front: crouched idle, shield bash |
| `warden-readable-raised.png`, `warden-l1-raised.png` | Team-colour variant; the L1 mesh |
| `warden-crowd-5000.png` | 5,000 instances in one draw call (the lab's crowd mode) |

## Budgets

| Item | Value | Limit |
| --- | --- | --- |
| L0 triangles | 790 | 800 |
| L1 triangles | 112 | 150 (docs/06 section 3) |
| Shadow proxy triangles | 36 | 40 |
| Vertices L0 / L1 | 988 / 141 | VAT width 4,096 |
| VAT rows (60 frames x 2) | 120 | 4,096 |
| Bake, L0 and L1 together | about 40 ms desktop, test bound 500 ms | load time, once |
| Draw calls for N units | 1 per type per LOD (lab crowd of 5,000: 1 unit draw) | |

## Clash with the Warden swapped in (bench, software GL, 10,000 soldiers, medium)

`models=warden` replaces Compact shield infantry only. With default LODs a clash at `fit` and
`battle` zoom draws L2 impostors, so the swap changes nothing (86,431 and 106,490 triangles,
14 draw calls, identical either way). To stress the meshes, `lod=` forces every soldier to one
level (this is not what ships):

| zoom | forced LOD | procedural recipes | Warden swapped in |
| --- | --- | --- | --- |
| fit | L0 | 3.23 M | 4.59 M |
| fit | L1 | 1.12 M | 1.20 M |
| battle (4,800 drawn) | L0 | 1.44 M | 2.20 M |
| battle (4,800 drawn) | L1 | 603 k | 657 k |

Reading: the Warden's L0 is about 2.8 times the triangles of the existing shield infantry
(790 against 278), and its L1 about 40% more (112 against 80). Forced-L1 at battle zoom already sat at
the 600 k Medium line before the swap; the 54 k the Warden adds is for one of four Compact
types. If every unit type is built to this standard, the L1 budget needs trimming (existing types sit at 80) or
the L0/L1 distance thresholds need to move; that is a task for the unit track, not this test unit.

## Team colour coverage (share of silhouette from the game camera, 8 headings)

| Variant | L0 | L1 |
| --- | --- | --- |
| Sheet (oxblood is dressing) | 4 to 8% | 4 to 9% |
| Readable (cloth in team colour) | 33 to 50% | 35 to 64% |

## Not verified
- Frame time or battery on any real device; the crowd mode reports fps but software GL numbers mean nothing.
- Sun shadows for the Warden in the full stage (the proxy exists and is tested for size only).
- Hands-on comparison by the product owner: this is the first unit, and the model is a low-poly
  likeness at 790 triangles, not the sheet's detail. Close-up fidelity is the open question.

## Refinement passes (model only, motion on hold)

Silhouette overlap (IoU) against the reference panels, emulated software renders, scratch tooling only.

| Pass | Focus | Front | Side | Rear |
| --- | --- | --- | --- | --- |
| v1 | proportions, silhouette | see PR | see PR | see PR |
| v2 | legs, boots, greaves | | | |
| v3 | torso, quilted coat, harness | | | |
| v4 | helmet comb, cheek guards, face, thumbs, shield brackets, boss rays | 0.77 | 0.78 | 0.80 |

Lofted shaping passes (the product owner called passes 1 to 4 blocky, so the method changed from boxes to smooth lofts, budget ignored):

| Pass | Focus | Front | Side | Rear | Vertices / triangles |
| --- | --- | --- | --- | --- | --- |
| v5 | every form as a loft: coat, skirt, trousers, greaves, sleeves, head, shield | 0.77 | 0.77 | 0.81 | 2,551 / 3,820 |
| v6 | legs and hands: knee cops, straps, boots, fingers, thumbs | 0.77 | 0.77 | 0.81 | 3,309 / 4,940 |
| v7 | torso: quilted channels, yoke, suspenders, belt, pouch | 0.77 | 0.77 | 0.80 | 4,077 / 6,140 |
| v8 | head and shield: helmet, brim, cheek guards, comb, brackets, rays | 0.76 | 0.75 | 0.79 | at the 4,096 vertex cap |

| v9 | game mesh: same loft recipe rebuilt at 780 triangles (752 vertices) with detail UVs; quilting, weave, leather grain and steel wear come from the detail atlas | 0.77 | 0.77 | 0.80 | 752 / 780 |

v9 is the budget path (800-triangle L0, 4,096 vertex limit untouched). The detail atlas is four 256 x 256 RGBA8 layers (about 1.4 MB with mipmaps), generated at load in about 30 ms on a desktop (CI bound 600 ms), sampled once in the L0 fragment shader, never at L1, the shadow proxy, the impostor or the depth pass. Cost on a real phone is unmeasured: no GPU or device here. Detail is procedural per material class, not ray-projected from the v8 mesh (docs/decisions.md 2026-11-29).

The VAT width limit of 4,096 vertices is the binding constraint on the lofted model, not triangles. Silhouette overlap does not improve from v5 on and v8 is slightly lower; the passes change how the surface reads, not the outline. Revisions 2 to 4 exceed the 800-triangle L0 budget (v4 about 1,210). The game uses revision 1; the lab exposes all. Raising the budget, and the team colour choice, are product-owner decisions. None of this is real-device or frame-time data.
