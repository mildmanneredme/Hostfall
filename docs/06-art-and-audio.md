# 06 Art and audio

## 1. Direction

**Modern 3D, read like a 2D board.**

- Stylised, low-polygon models with clean, chunky proportions and strong
  silhouettes that survive at 12 pixels tall. Heads, weapons and shields are
  oversized by about 20%.
- Physically based lighting kept simple: one sun, one sky ambient, baked-look
  ambient occlusion in vertex colours. Soft colour grading. No photorealism.
- Flat, readable ground: muted terrain palette so that units and team colour
  carry the contrast. Units are the most saturated things on screen.
- Team colour covers at least 30% of every unit's visible surface from the
  camera angle, applied through a mask so any player colour works.
- Fixed camera means models are only ever seen from above and one side.
  Detail budget goes to tops, shoulders, backs and banners.

### Faction looks

| Faction | Shape language | Materials | Motion |
| --- | --- | --- | --- |
| Halden Compact | Rectangles and straight lines; blocks of men; tall banners | Wool, steel, brass, painted wood | Drilled, synchronised |
| Skein | Curves, strands and knots; no straight edges; never symmetrical | Wet fibre, chitin, bioluminescent nodes | Flowing, continuous, staggered |
| Kilnborn | Wedges and facets; thick limbs, small heads | Glazed ceramic, cracked clay, brass, visible furnace glow that brightens with Heat | Heavy, deliberate, with sharp bursts |

Each faction must be identifiable from the silhouette of a single squad at
Theatre zoom with team colour removed.

## 2. Placeholder-first strategy

The game is built and tuned on **procedural placeholder art generated in
code**, so no milestone before M12 depends on an artist or on downloaded
assets.

- `render/units/placeholder.ts` builds each unit type's mesh from primitives
  (capsules, boxes, cones) according to a small recipe in the unit's data
  definition: body size, a weapon shape, a faction silhouette cue.
- Placeholder animation clips (idle bob, walk cycle, attack lunge, death
  fall) are generated procedurally and baked into vertex animation textures
  at load time through **the same code path real assets will use**.
- Impostor atlases for LOD L2 are rendered at load time from the L1 mesh
  into an off-screen target (8 directions by 4 frames).
- Terrain uses procedural splat textures and noise.

This means the art swap in M12 replaces data, not architecture.

## 3. Production asset pipeline (M12)

1. Models authored in Blender, exported as glTF 2.0 (`.glb`), one file per
   unit type with clips named `idle`, `walk`, `attack`, `die`, plus any
   ability clips.
2. A Node build script (`tools/bake-units`) reads each `.glb`, produces: L0
   and L1 meshes (L1 by decimation or an authored `_lod1` mesh), a vertex
   animation texture per unit (positions, with normals packed), an impostor
   atlas, and a manifest with frame ranges.
3. Textures are compressed to KTX2. One albedo atlas and one mask atlas
   (team colour, emissive, roughness) per faction.
4. Output goes to `public/assets/` with content hashes; the manifest is what
   the renderer loads.

Budgets per unit type: L0 up to 800 triangles (Massive units up to 2,500),
L1 up to 150, at most 16 frames per clip at 12 fps in the animation texture,
one material.

Who makes the final models is an open decision (see
[09-open-decisions.md](09-open-decisions.md)). The plan's default is to ship
the first public build with *polished procedural* art: improved recipes,
proper lighting, and effects, which is achievable without an artist.

## 4. Effects

- All effects come from fixed pools of instanced quads driven by snapshot
  events. Budgets per quality tier: 500, 1,500 and 4,000 live particles.
- Readability first: muzzle flashes and tracers show who is shooting whom at
  Battle zoom; impact dust shows where artillery lands; faction states are
  visible on the squad (routing squads drop their banner, withering broods
  desaturate, Kilnborn glow from dull red to white).
- Corpses fade after 20 seconds on High, 8 on Medium and are not drawn on
  Low. Scorch and blood decals are a pooled ring buffer.

## 5. Audio

- Web Audio API, unlocked on the first user gesture.
- **Scale-aware mixing:** never play one sound per soldier. The sim's fx
  events are bucketed per squad per tick, and the mixer plays layered loops
  whose volume follows the amount of fighting on screen (skirmish, battle,
  roar), plus a small number of positional one-shots for the nearest and
  largest events. Hard cap of 24 simultaneous voices on mobile, 48 on
  desktop.
- Each faction has its own acknowledgement sounds, combat palette and a
  music stem set that layers by match intensity.
- Placeholder audio until M12 is synthesised in code (short oscillator and
  noise bursts) so there are no asset or licensing dependencies.
- Any third-party asset, visual or audio, must be CC0 or explicitly licensed
  for this use, recorded in `docs/asset-licences.md` in the PR that adds it.
  Never use assets extracted from another game.
