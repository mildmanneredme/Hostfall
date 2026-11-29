# Art reference

Reference material for the look in [art doc section 1](../06-art-and-audio.md).

| File | What it is |
| --- | --- |
| `now-vs-target.jpg` | What M1 draws next to the target, at Battle and Theatre zoom |
| `target-close.jpg`, `target-battle.jpg`, `target-theatre.jpg` | The earlier stylised mockup at three zoom stops (now the Low/Medium path) |
| `look-target-hifi.html`, `hifi-*.jpg`, `now-vs-hifi.jpg` | **Current target.** The high-fidelity mockup: PBR, image-based light, sun shadow map, GTAO, bloom, SMAA, grass and wind. Open it in a browser (three 0.187.0 from a CDN); desktop GPU recommended |
| `look-target.html` | The mockup itself: a single self-contained three.js page (three 0.187.0 from a CDN) with the game's camera angle. Open it in a browser and use the Close, Battle and Theatre buttons |

See the [faction turnarounds](./faction-turnarounds/README.md) for 13 full-resolution modeling sheets with attachment, scale and blockout notes.

See the [faction motion atlas](./faction-motion/README.md) for proposed loadouts and four-pose animation boards across the roster.

See the [procedural unit plan](./procedural-unit-plan.md) for how the first unit (Halden Warden) is built from a skeleton and baked into the game's vertex-animation renderer, and `/unit-lab/` (run `npm run dev`) for the live comparison against its sheet.

The mockups are throwaway sketches to agree the look. It is not production
code and does not follow the repository's rules (it allocates freely, has no
LOD, animation or sim, and bakes its light texture on the main thread). Use
it for colours, proportions and shader ideas; build the real thing to the
art track tasks in the build plan.
