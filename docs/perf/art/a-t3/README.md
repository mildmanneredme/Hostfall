# A-T3: sun shadows

Emulated only: headless Chromium, software GL (SwiftShader), 1280x720, dpr 1, cloud container.
Software GL runs shaders on the CPU, so frame times show relative cost, not phone timings.

## What it is

One depth map from an orthographic camera along the sun's rays, 2048 texels on Medium, 4096 on
High, none on Low. The window is fitted to the visible ground box whenever the view changes and
snapped to whole texels (no crawling while panning). L0 and L1 soldiers cast through depth-only
twin meshes that share the unit geometry and uniforms (so the vertex animation matches exactly).
Terrain stays out of the map: the light bake already gives it self-shadowing. Receivers (terrain,
soldiers) sample it in `shadowVis` (lighting chunk): 3x3 taps on High, 2x2 on Medium, constant
bias plus a normal offset, faded at the window edge. Low never compiles the sampling code.
Three.js 0.187 has no `PCFSoftShadowMap`, and this pass does not use three's shadow system.

## clash, 10,000 soldiers (software GL), before to after

| Preset / zoom | Calls | Triangles (incl. shadow pass) | Frame ms |
| --- | --- | --- | --- |
| Medium / close | 8 to 12 | 186,432 to 354,432 | 227 to 273 |
| High / close | 8 to 12 | 186,432 to 354,432 | 236 to 320 |
| Medium / fit | 8 | 38,432 | 330 to 341 (no casters at L3) |
| High / fit | 8 | 38,432 | 347 to 371 |
| Medium / battle (L2) | 8 | 31,232 | 271 to 267 (no casters at L2) |
| Medium pan / battle | 12 | 210,432 | n/a |

Medium `clash` (battle and fit) and `pan` stay far under the 600k triangle limit including the
shadow pass (an e2e test checks clash battle and fit). Shadow cost is only paid where L0 or L1
soldiers are drawn, which is Close; at Battle and beyond the casters are off.

## Not done

- Blob shadows for Low and for L2 impostors are A-T6.
- Terrain, props and standards as casters arrive with A-T7 and A-T6 (the caster layer is
  `SHADOW_LAYER` in `units/unitRenderer.ts`).
- Real-device cost on Medium and High is still to be measured.
