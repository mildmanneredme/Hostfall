# Art reference

Reference material for the look in [art doc section 1](../06-art-and-audio.md).

| File | What it is |
| --- | --- |
| `now-vs-target.jpg` | What M1 draws next to the target, at Battle and Theatre zoom |
| `target-close.jpg`, `target-battle.jpg`, `target-theatre.jpg` | The mockup at three zoom stops |
| `look-target.html` | The mockup itself: a single self-contained three.js page (three 0.187.0 from a CDN) with the game's camera angle. Open it in a browser and use the Close, Battle and Theatre buttons |

The mockup is a throwaway sketch to agree the look. It is not production
code and does not follow the repository's rules (it allocates freely, has no
LOD, animation or sim, and bakes its light texture on the main thread). Use
it for colours, proportions and shader ideas; build the real thing to the
art track tasks in the build plan.
