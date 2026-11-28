# A-T4: map edge, cloud sea, water

Emulated only: headless Chromium, software GL (SwiftShader), 1280x720, dpr 1, cloud container.
Frame times vary about 20 percent between runs here, so read them as ranges.

## What it is

- **Cliff walls:** each border chunk carries a wall strip (vertices with `position.y` = drop 0 or
  1 and an outward normal). The terrain vertex shader turns it into a leaning, wavering rock
  face that drops to below the cloud sea; the fragment shader already gives steep faces slate
  with strata. No extra draw call. The brief asked for the heightfield to fall away over the last
  10 to 15 m; the walls drop from the border instead, so the whole map stays walkable ground
  that agrees with the sim, and the render never shows soldiers on a slope the sim does not have.
- **Cloud sea:** one quad at y = -14 reaching five map sizes, a four-octave noise shader lit from
  the preset (warm billow tops towards the sun, cool troughs), fading into the haze. It is drawn
  after the terrain so the depth test rejects every hidden pixel. One draw call.
- **Water:** one plane at `waterLevel` (a stage option and `water=` in `/bench`), off by
  default because no map has water yet. Depth below the surface comes from the height texture,
  so the shore follows the terrain with no geometry; the plane is discarded where the ground is
  above it. Low roughness through the shared PBR (sky reflection, sun glint), scrolling ripple
  normals, shallow-to-deep teal tint, pale shoreline band. One draw call.

## clash, 10,000 soldiers (software GL)

| Preset / zoom | Calls | Triangles | Frame ms, A-T3 to now |
| --- | --- | --- | --- |
| Low / battle | 8 to 9 | 31,232 to 32,002 | 166 to 169 |
| Medium / fit | 8 to 9 | 38,432 to 39,202 | 341 to 380 to 398 |
| High / fit | 8 to 9 | 38,432 to 39,202 | 371 to 358 to 474 |
| Medium / close | 12 to 13 | 354,432 to 355,202 | 273 to 311 to 344 |

One extra call (the sea); water would be a second. Medium stays far under 600k triangles. The
extra triangles are the wall strips and the two quads.

## Not done

- Real-device check; wind and shore foam animation beyond the ripple normals.
- The strategic view is close to top-down, so the cliffs read mostly as the thin dark edge;
  they show from the tilted Theatre and Close views.
