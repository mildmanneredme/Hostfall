# 06 Art and audio

## 1. Direction

### 1.1 The look in one line

**A high-fidelity living battlefield.** Physically based, sun-lit 3D: a low
warm sun with real shadows, ambient occlusion in every crease, wind moving
through grass and trees, metal that catches the light, glazed ceramic that
gleams, bioluminescence that blooms, and the edge of the world falling away
into a sea of cloud. The product owner asked for AAA-grade quality
(2026-11-28): this is the target on desktop and on the High preset, with
phones scaling it down by quality tier (section 1.10), never the other way
round.

Two mockups live in [`docs/art/`](art/). `look-target-hifi.html` is the
current target: PBR materials, image-based lighting, a real-time sun shadow
map, GTAO ambient occlusion, bloom, SMAA, grass and wind. `look-target.html`
is the earlier stylised "relief map" sketch. Its baked light texture, cloud
sea, contour lines and blob shadows survive as the Low and Medium path and
as an optional tactical overlay. The `.jpg` files are screenshots.

The signatures that make it ours are the cloud-sea plateau edge, the
faction materials (drilled wool and steel, glazed fired ceramic with
furnace cores, wet chitin with bioluminescent nodes), tall squad standards,
and an optional contour-line tactical overlay. Do not borrow any other
game's HUD layout, unit designs, palettes or terrain style.

### 1.1a Where the models come from

The product owner chose **AI-generated 3D models** (text-to-3D) for units,
structures and props (2026-11-28). The path:

1. A text-to-3D service produces one `.glb` per unit type from a written
   brief (silhouette, materials, team-colour regions from section 1.6).
   Prompts describe our own designs only and never name or describe an
   existing game, its factions, units or art (CLAUDE.md "Original work
   only").
   The service, its account and every paid run need the product owner's
   approval; its licence terms for commercial use are recorded in
   `docs/asset-licences.md` before any output is committed. At the time of
   writing no such service is connected to the build sessions (the Figma
   Weave connector needs the product owner to link their Weave account).
2. Generated meshes go through the glTF import and bake path (art track
   A-T11, which pulls the core of M12-T1 forward): decimation to the
   section 3 triangle budgets, a rig or procedural clips baked into the
   vertex animation texture, team-colour mask and emissive painted or
   assigned by material slot, and impostors rendered from the result.
3. Until then, and as the permanent fallback, **high-detail procedural
   recipes** (smooth capsules, lathed and displaced shapes, per-part
   material layers) give the same silhouettes and materials, so the swap is
   data, not architecture.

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

All lit materials are physically based (three.js `MeshStandardMaterial` or
`MeshPhysicalMaterial`, extended with `onBeforeCompile` for instancing,
vertex animation and wind), lit by one sun, a hemisphere fill and
**image-based lighting** from a procedural sky baked once to a PMREM
environment map at load. The Low preset may fall back to a cheaper shared
lighting chunk (`render/materials/lightingGlsl.ts`) with the same light
preset so every tier agrees:

- **Sun:** one directional light, low (about 35 degrees elevation) from the
  west-south-west, so shadows fall up and to the right on screen and the
  south-facing sides the camera sees are partly lit. Warm (about 1.0, 0.84,
  0.62), intensity about 2 before tone mapping.
- **Sky ambient:** hemisphere term from cool sky blue above to warm earth
  bounce below, about 0.75 of the sun's strength in total.
- **Shadows:** one sun shadow map fitted to the visible ground each frame
  the view changes, soft (PCF), 4096 on High and 2048 on Medium, cast by
  terrain, props, standards and soldiers drawn at L0 and L1. Low uses the
  baked light texture plus blob shadows (section 1.4 and 1.6).
- **Wrap lighting** (Low path only): about 20% wrap so shadow sides of
  units stay readable.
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
- **Surface detail:** tiling detail normal and roughness maps generated in
  code at load (periodic noise, so no seams), blended per layer, so the
  ground has grain and pebbles at Close zoom. No visible repetition at
  Battle zoom: break tiling with macro variation.
- **Contour lines** are a **tactical overlay**, off by default: a thin
  line every 2 m and a stronger one every 10 m, drawn with screen-space
  derivatives, shown when the player toggles it and faded in at Strategic
  zoom.
- **Baked light texture:** at load, a CPU pass over the heightfield writes
  one RGBA8 texture: R = sun visibility (terrain self-shadow by marching
  towards the sun, plus soft shadows of trees and rocks), G = ambient
  occlusion. High uses G as large-scale AO under GTAO; Medium and Low use
  both channels in place of the shadow map for distant terrain. Resolution 1 m per texel (0.5 m on High). Static scenery
  therefore has real long shadows at zero per-frame cost. Structures
  placed during play re-bake only their own tile.
- **Map edge:** maps are plateaus. The heightfield falls away in rock cliffs
  over the last 10 to 15 m into a **cloud sea**: one large plane below the
  map with an animated noise shader, lit by the same light preset. At
  Strategic zoom the whole map reads as an island in the clouds.
- **Water:** one plane at the map's water level, physically based with low
  roughness so it reflects the sky environment, depth-tinted teal,
  scrolling ripple normals, sun glint, a pale shoreline band, and the same
  haze.

### 1.5 Decoration

Cosmetic scenery is render-only data scattered deterministically from the
map (seeded by map id, not by the sim) and drawn instanced:

- Layered conifers and lumpy round-crowned broadleaf trees, displaced
  rocks and boulders on slopes, and an **instanced grass field** (clumps
  of tapered blades) over meadows at Close and Battle zoom, densest near
  the camera centre, culled by chunk.
- Trees and grass sway with wind in the vertex shader.
- Battle areas and roads stay open; density follows a forest mask.
- Each kind is one draw call per LOD; Theatre and Strategic use a cheaper
  LOD (fewer facets) for trees.

### 1.6 Soldiers

Placeholder recipes are upgraded from boxes to **high-detail procedural
models** (until AI-generated models replace them, section 1.1a): smooth
capsules, lathed and displaced shapes, rounded heads, slightly oversized
headgear and weapons. Each vertex carries albedo, a team-colour mask, and
a **material class** (cloth, metal, glaze, glow) that sets roughness,
metalness, clearcoat and emission in one shader, so a unit type is still
one draw call per LOD.

- **Per-instance tint jitter** of about 5% value so ranks do not look
  cloned, and small heading jitter for Skein.
- **Real shadows** from the sun shadow map for soldiers at L0 and L1 on
  Medium and High.
- **Directional blob shadows** on Low, and for L2 impostors on every tier
  (none under L3 squad icons): one instanced quad per soldier, stretched away from the sun, in one draw call. They replace
  per-soldier shadow maps at every quality tier.
- **Squad standards:** one tall banner per squad (Compact and Kilnborn;
  Skein carry a glowing crest instead), team-coloured cloth with a
  per-player shape sigil, swaying in the wind. One draw call for all.

| Faction | Silhouette | Palette (base, then team mask) | Emissive |
| --- | --- | --- | --- |
| Halden Compact | Upright figures in tight ranks; tall caps with plumes; packs and crossbelts; long arms with bayonets | Team-coloured coats, oatmeal wool, blackened steel, brass, walnut | None |
| Skein | Low, asymmetric, curled forms; several knotted body masses; feelers; loose staggered broods | Wet teal-black chitin, moss fibre; team colour on the dorsal crest | Bioluminescent nodes in team colour |
| Kilnborn | Big faceted wedge torsos on thick legs, tiny heads, oversized fists; wide spacing | Team-coloured clearcoat glaze on the torso, pale glaze rim, fired clay limbs, brass fittings | Furnace core with bloom, dull red to white with Heat |

### 1.7 Post-processing and grade

- **High:** render pass, GTAO ambient occlusion, bloom (threshold high, so
  only emissives and sun glints bloom), tone map and grade (output pass),
  SMAA. A one-pixel ink outline on units and a gentle tilt-shift at Close
  zoom are optional extras that ship only if they cost under 0.5 ms on the
  desktop reference.
- **Medium:** one combined pass: tone map, split-tone grade, light bloom
  from a single downsampled buffer, vignette. Baked AO instead of GTAO.
- **Low:** no post pass. Tone mapping (ACES filmic) happens in the
  materials.
- The grade on every tier: cool shadows, warm highlights, a slight
  saturation lift, gentle vignette.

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
| Sun shadow map | casters again (L0, L1 soldiers, props, terrain) on Medium and High | casters again | none beyond uniforms |
| Grass field | 1 | at most 300 k (High), 100 k (Medium), 0 (Low) | none beyond uniforms |
| Post | High: about 6 full-screen passes (GTAO, bloom chain, output, SMAA); Medium: 2; Low: 0 | small | none |
| Light bake at load | 0 | 0 | under 300 ms on the mobile reference for a Medium map, off the critical path where possible |

**Medium is the phone default, so its total is a hard check:** on Medium,
`clash` (`zoom=battle` and `zoom=fit`) and `pan` stay under 600 k triangles
per frame *including the shadow pass*. If that fails, cut in this order:
(1) decoration and terrain stop casting into the shadow map at Theatre zoom
and beyond and rely on the light bake; (2) the shadow map covers Close and
Battle zoom only; (3) grass density halves; (4) decoration density drops.

The High post chain (EffectComposer, GTAO, bloom, SMAA) and the glTF loader
are loaded with dynamic `import()` so the 250 KB gzipped entry budget is not
spent on code phones never run.

The High preset is allowed to spend the desktop reference's full budgets
(docs/04 section 2) and is expected to be the default on desktop only;
phones default to Medium or Low through the start-up probe. The `clash`
bench at 10,000 soldiers must stay within the docs/04 section 2 budgets on
every preset at its device class, and the frame time on the product owner's desktop
and phone must not rise by more than 2 ms on Low and 5 ms on Medium at Battle zoom
over the pinned M1 baseline, with High judged against the desktop budget in [docs/perf/M1.md section 7](perf/M1.md). If a feature breaks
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
