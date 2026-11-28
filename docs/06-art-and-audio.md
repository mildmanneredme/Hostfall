# 06 Art and audio

## 1. Direction

### 1.1 The look in one line

**A living relief map.** The battlefield is a hand-made surveyor's model that
has come alive: warm low sunlight raking across sculpted ground, contour
lines etched into the land, small lacquered armies marching across it, and
the edge of the world falling away into a sea of cloud.

This is the target the procedural art builds towards now (the art track in
the build plan), not a reskin deferred to M12. A reference mockup lives in
[`docs/art/`](art/): `look-target.html` renders it in the browser with the
game's camera, and the `.jpg` files are its Close, Battle and Theatre views
next to what M1 drew.

Why this look: an orthographic, fixed-angle camera shows the ground far more
than the sky, so the ground has to carry the beauty. Contours, raking light
and baked shadows make height readable at a glance, and height is a game rule
(high ground, cover, line of sight). It is also cheap: almost all of it is
baked once at load or done in the terrain shader, so it costs little at
10,000 soldiers.

It must not resemble an existing RTS. The signatures that make it ours are
the contour lines, the cloud-sea edge, the lacquered-miniature units with
tall squad standards, and the faction materials below. Do not borrow any
other game's HUD layout, unit designs, palettes or terrain style.

### 1.2 Principles

- **Modern 3D, read like a board.** Stylised, low-polygon models with
  chunky proportions and strong silhouettes that survive at 12 pixels tall.
  Heads, headgear, weapons and shields are oversized by about 20%.
- **Units are the most saturated things on screen.** The ground is muted
  (sage, straw, umber, slate); team colour and emissives carry the contrast.
- **Team colour covers at least 30% of every unit's visible surface** from
  the camera angle, applied through a mask so any player colour works.
- **Fixed camera** means models are only seen from above and from the
  south. Detail goes to tops, shoulders, backs and banners.
- **Light tells the time of day, not the faction.** One light preset per map.
- **Every visual cue that matters to play has a non-colour form** (shape,
  motion or icon), per the input doc's accessibility rules.

### 1.3 Light and atmosphere

A shared lighting chunk (`render/materials/lightingGlsl.ts`) is used by
every lit material so terrain, props and units agree:

- **Sun:** one directional light, low (about 35 degrees elevation) from the
  west-south-west, so shadows fall up and to the right on screen and the
  south-facing sides the camera sees are partly lit. Warm (about 1.0, 0.84,
  0.62), intensity about 2 before tone mapping.
- **Sky ambient:** hemisphere term from cool sky blue above to warm earth
  bounce below, about 0.75 of the sun's strength in total.
- **Wrap lighting:** about 20% wrap so shadow sides of units stay readable.
- **Rim light:** a Fresnel term tinted by the sun on units and banners only,
  so soldiers separate from the ground at every zoom.
- **Haze:** height fog (valleys and the cloud sea go pale and blue) plus a
  light aerial perspective towards the top of the screen. No distance fog
  that hides units.
- **Cloud shadows:** slow drifting shadow shapes computed in the terrain and
  unit shaders from a cheap analytic pattern, about 25% darkening.
- **Light presets** are data: sun direction, sun colour, sky and bounce
  colours, haze colour, grade. Ship *Golden afternoon* first; *Overcast
  morning* and *Ember dusk* follow in M12 for map variety.

### 1.4 Terrain

- **Layers:** meadow (two greens), sun-dried heath, packed earth, slate rock
  with horizontal strata on cliffs, river silt near water. Weights from
  height, slope and two noise scales; large-scale colour variation so no two
  hills look the same. No high-frequency camouflage blotches.
- **Contour lines:** a thin dark line every 2 m of height and a stronger one
  every 10 m, drawn with screen-space derivatives so they stay one pixel
  wide at every zoom. Faded on steep faces and under water. This is the
  signature of the look and doubles as a height readout.
- **Baked light texture:** at load, a CPU pass over the heightfield writes
  one RGBA8 texture: R = sun visibility (terrain self-shadow by marching
  towards the sun, plus soft shadows of trees and rocks), G = ambient
  occlusion. Resolution 1 m per texel (0.5 m on High). Static scenery
  therefore has real long shadows at zero per-frame cost. Structures
  placed during play re-bake only their own tile.
- **Map edge:** maps are plateaus. The heightfield falls away in rock cliffs
  over the last 10 to 15 m into a **cloud sea**: one large plane below the
  map with an animated noise shader, lit by the same light preset. At
  Strategic zoom the whole map reads as an island in the clouds.
- **Water:** one plane at the map's water level, depth-tinted teal, animated
  ripple normals, sun glint, a pale shoreline band, and the same haze.

### 1.5 Decoration

Cosmetic scenery is render-only data scattered deterministically from the
map (seeded by map id, not by the sim) and drawn instanced:

- Faceted conifers, round-crowned broadleaf trees, rocks and boulders on
  slopes, and grass tufts at Close zoom only.
- Trees and grass sway with wind in the vertex shader.
- Battle areas and roads stay open; density follows a forest mask.
- Each kind is one draw call per LOD; Theatre and Strategic use a cheaper
  LOD (fewer facets) for trees.

### 1.6 Soldiers

Placeholder recipes are upgraded from boxes to **lacquered miniatures**:
tapered and faceted primitives, rounded heads, oversized headgear and
weapons, vertex-colour materials with baked-look ambient occlusion (feet
darker), a team-colour mask, and an emissive channel.

- **Per-instance tint jitter** of about 5% value so ranks do not look
  cloned, and small heading jitter for Skein.
- **Directional blob shadows** under every soldier drawn at L0 to L2 (none
  under L3 squad icons): one instanced quad per soldier, stretched away from the sun, in one draw call. They replace
  per-soldier shadow maps at every quality tier.
- **Squad standards:** one tall banner per squad (Compact and Kilnborn;
  Skein carry a glowing crest instead), team-coloured cloth with a
  per-player shape sigil, swaying in the wind. One draw call for all.

| Faction | Silhouette | Palette (base, then team mask) | Emissive |
| --- | --- | --- | --- |
| Halden Compact | Upright rectangles in tight ranks; square caps with plumes; packs; long arms held high | Oatmeal wool, blackened steel, brass, walnut; team colour on tabard, shoulder bar, pack and plume | None |
| Skein | Low, asymmetric, curled forms; several knotted body masses; feelers; loose staggered broods | Wet teal-black chitin, moss fibre; team colour on the dorsal crest | Bioluminescent nodes in team colour |
| Kilnborn | Big faceted wedge torsos on thick legs, tiny heads, oversized fists; wide spacing | Team-coloured glaze on the torso, pale glaze rim, fired clay limbs, brass fittings | Furnace core, dull red to white with Heat |

### 1.7 Post-processing and grade

- **Low:** no post pass. Tone mapping (ACES filmic) and output conversion
  happen in the materials; the grade is a small per-material colour matrix.
- **Medium and High:** one combined full-screen pass, as the performance doc
  allows: tone map, split-tone grade (cool shadows, warm highlights), a
  slight saturation lift, and vignette.
- **High only, optional and measured:** a one-pixel ink outline from depth
  on units, and a gentle tilt-shift blur at the top and bottom of the screen
  at Close and Battle zoom. Each ships only if it costs under 0.5 ms on the
  desktop reference.

### 1.8 Ambient effects

From the same pooled, instanced particle system that M5-T5 later feeds with
combat events: dust kicked up behind marching squads (one emitter per squad,
never per soldier), drifting pollen or motes in sunlight, Skein spores,
Kilnborn embers. They count against the particle budgets in section 4.

### 1.9 UI tone

The HUD is the surveyor's kit around the map:

- Dark slate translucent panels (about `#0e1418` at 75% opacity with a
  light backdrop blur where supported), hairline brass edges (`#c9a45c`),
  parchment text (`#ece4cf`), muted labels (`#a9a28f`).
- Labels in small capitals with wide tracking; numbers in a tabular figure
  style. One display face for headings and one UI face, both licensed for
  use (OFL or similar), self-hosted and recorded in
  `docs/asset-licences.md`; system fonts until then.
- Colours are CSS custom properties in `src/ui/theme.css` so later HUD work
  in M6 inherits them. Touch targets stay at least 44 CSS px.

### 1.10 Budgets for the look

These sit inside the performance doc's budgets; they do not add to them.

| Item | Draw calls | Triangles (Theatre view) | Per frame CPU |
| --- | --- | --- | --- |
| Terrain, water, cloud sea | at most 4 plus terrain chunks | as today plus 4 | none beyond uniforms |
| Decoration | at most 6 | at most 60 k (Low, mobile floor), 150 k (Medium), 400 k (High, desktop); on Low, density is set so `clash` and `pan` stay under the floor's 300 k total | none beyond uniforms |
| Blob shadows and standards | 2 | 2 per soldier drawn at L0 to L2 (none under L3 icons) plus a few hundred | none beyond uniforms |
| Post pass | 1 (Medium, High) | 2 | none |
| Light bake at load | 0 | 0 | under 300 ms on the mobile reference for a Medium map, off the critical path where possible |

The `clash` bench at 10,000 soldiers must stay within the M1 gate figures
on every quality preset, and the frame time on the product owner's desktop
and phone must not rise by more than 2 ms at Battle zoom over the pinned M1
baseline in [docs/perf/M1.md section 7](perf/M1.md). If a feature breaks
that, it goes behind High or is cut.

### 1.11 Faction silhouette rule

Each faction must be identifiable from the silhouette of a single squad at
Theatre zoom with team colour removed.

## 2. Placeholder-first strategy

The game is built and tuned on **procedural placeholder art generated in
code**, so no milestone before M12 depends on an artist or on downloaded
assets.

- `render/units/placeholder.ts` builds each unit type's mesh from primitives
  (tapered cylinders, facets, rounded heads, boxes) according to a small
  recipe in the unit's data definition: body size, parts, colours, team
  mask, emissive, and a faction silhouette cue (section 1.6).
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
the first public build with *polished procedural* art: the recipes, lighting,
terrain and effects of section 1, built in the art track of the build plan,
which is achievable without an artist.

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
