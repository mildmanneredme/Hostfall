# A-T13: post-track fixes

Follow-ups from the A-T11 review and the art report (A-T12). Emulated only: headless Chromium,
software GL, cloud container.

## Light bake at 2 m texels
`bake-1m-vs-2m-theatre-medium.jpg` and `bake-1m-vs-2m-strategic-medium.jpg` put the 1 m bake
(left) beside the 2 m bake (right) at Theatre and Strategic on Medium. The baked shadows and forest
floor read the same; soldier and cloud positions differ because the clock runs at 2 to 4 fps and the
frames are not at the same time.

| | Before (1 m) | After (2 m) |
| --- | --- | --- |
| `lightBakeMs`, Low | 1.14 s | 0.34 s |
| `lightBakeMs`, Medium | 1.17 s | 0.32 s |
| `lightBakeMs`, High | 1.22 s | 0.32 s |

The phone target is 300 ms (art doc 1.10); nobody has measured a phone. The decision and the next
step if a phone is still over are in `docs/decisions.md`.

## glTF importer (Codex review of #49)
- The authored-clip bake now runs its animation mixer on the imported scene root, so a skinned mesh
  inside a group with a sibling armature binds its bones and updates its matrices.
- Rigid meshes (a weapon or helmet on a bone) are sampled at their current node transform in every
  frame, so equipment moves with the body. Both cases have a test that fails on the old importer.

## Medium pan headroom
Not changed. A breakdown at Medium found terrain at a steady 75k triangles; scenery and soldiers vary
with the view. Pan peaks (up to 577k in some runs, 305k to 474k in others) depend on where the sweep
is when the sampler runs, and no single cut was clearly safe without a real-device frame-time
measurement. The cut order in art doc 1.10 stays the plan if a later task raises it.
