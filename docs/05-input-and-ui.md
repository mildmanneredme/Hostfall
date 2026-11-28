# 05 Input and UI

The same game must be fully playable with one thumb on a phone, on a
foldable in any posture, and with mouse and keyboard. Squad-level control is
what makes that possible: targets are big, there are tens of things to
command rather than hundreds, and the Skein can be played almost entirely by
painting.

## 1. Input architecture

```
Pointer Events (mouse, touch, pen) ┐
Keyboard                           ├─► device adapters ─► gesture recognisers ─► Intents ─► app
Wheel / trackpad                   ┘                                              │
                                                                  camera, selection, commands
```

- Use **Pointer Events** only (no separate touch and mouse code paths). Set
  `touch-action: none` on the game canvas. Call `setPointerCapture` on drags.
- Device adapters turn raw events into gestures. Gesture recognisers emit
  **Intents**, which are device-independent:

| Intent | Meaning |
| --- | --- |
| `selectAt(point, additive)` | Select the squad under the point |
| `selectArea(shape, additive)` | Select all own squads inside a rectangle or lasso |
| `selectSimilar(point)` | Select all on-screen squads of that unit type |
| `contextCommand(point, queued)` | Smart order: move, attack, capture, or follow depending on target |
| `attackMove(point, queued)` | Explicit attack-move |
| `faceDrag(from, to)` | Move to `from`, form up facing along the drag with that frontage |
| `paintPath(points)` | Skein Current, or a waypoint path for other factions |
| `cameraPan(delta)`, `cameraZoom(factor, focus)`, `cameraJump(worldPoint)` | Camera |
| `ability(id, target?)`, `stance(id)`, `formation(id)`, `group(n, op)` | Command panel and hotkeys |

- Everything downstream of Intents (selection logic, command building,
  camera) is shared by all devices and is tested without any device.
- The input mode is not "is this a phone" but "what was the last pointer
  type". A foldable with a mouse attached, or a touch-screen laptop, switches
  live between touch and mouse behaviours.

## 2. Desktop controls

| Action | Input |
| --- | --- |
| Select squad | Left click on banner or formation |
| Add or remove from selection | Shift + left click |
| Box select | Left drag |
| Select all of type on screen | Double click, or Ctrl + click |
| Smart order | Right click |
| Face and frontage | Right drag |
| Attack-move | A then left click |
| Queue order | Hold Shift |
| Control groups | Ctrl + 1 to 9 assign, 1 to 9 recall, double-tap to jump camera |
| Camera pan | WASD or arrows, screen-edge scroll (optional), middle drag |
| Camera zoom | Wheel, trackpad pinch |
| Jump to last alert | Space |
| Abilities, stances | Q W E R row hotkeys mapped to the command panel grid, shown on the buttons |
| Pause, menu | Esc |

All bindings are data in one file and remappable in Settings.

## 3. Touch controls

Designed for landscape phones held in two hands, thumbs near the bottom
corners. Every action is reachable without a second finger except zoom.

| Action | Gesture |
| --- | --- |
| Select squad | Tap its banner or formation |
| Deselect | Tap the deselect button, or tap empty ground with nothing to order |
| Smart order | With a selection, tap ground or an enemy |
| Camera pan | One-finger drag starting on empty ground |
| Camera zoom | Two-finger pinch. Also a zoom rocker on the HUD for one-handed play |
| Area select | Tap the **Select** mode button, then drag a lasso. Or long-press (350 ms) on ground and drag. Mode exits after one selection |
| Add to selection | Tap more banners while **Multi** toggle is on |
| Select all of type on screen | Double-tap a squad |
| Face and frontage | Drag starting on a selected squad's banner |
| Paint path or Skein Current | Tap the **Paint** button, then drag |
| Attack-move, abilities, stance, formation | Command panel buttons; targeted abilities then take a tap |
| Queue order | **Queue** toggle on the command panel |
| Control groups | Army bar cards: tap to select, double-tap to jump, long-press to assign |
| Jump camera | Tap or drag on the minimap |

Rules:

- Minimum hit target 44 by 44 CSS px; squad banners scale up on touch to
  meet it at every zoom level. When banners overlap, a tap opens a small
  fan-out chooser rather than guessing.
- A drag is recognised after 8 px of movement on touch and 4 px on mouse.
- Every order gives immediate local feedback (marker on the ground, banner
  pulse) on the same frame, before the sim confirms it.
- Haptic tick on order confirmation where the Vibration API exists. Off by
  default; in Settings.
- No hover-only information. Anything shown on hover on desktop is available
  by tapping the selected squad's card on touch.
- Prevent browser gestures from stealing input: disable pull-to-refresh and
  double-tap zoom on the game surface, block the context menu, and offer a
  fullscreen button.

## 4. HUD

DOM overlay above the canvas. Regions:

| Region | Content |
| --- | --- |
| Resource bar | Faction resource readouts, Command Points, Dominion countdown, match clock, menu |
| Minimap | Terrain, fog, Wellspring ownership, squads as dots, camera rectangle, alerts |
| Army bar | Control group cards, each showing unit icons, summed strength, a state warning |
| Selection panel | Selected squads as cards with strength, state meter and veterancy |
| Command panel | Context buttons in a 4 by 3 grid: orders, stances, formations, abilities, faction actions |
| Alerts | Under attack, squad routed or quenched, Wellspring lost, production done; tap to jump |
| Faction panel | Faction-specific control: Compact production queue, Skein brood-mix sliders and Currents list, Kilnborn Draw allocation |

### Layouts

The layout is chosen from viewport size, aspect ratio and fold state, and
re-evaluated live on resize, rotation and fold.

| Layout | When | Arrangement |
| --- | --- | --- |
| Desktop | Width 1024 CSS px or more, fine pointer | Classic: minimap bottom-left, selection panel bottom-centre, command panel bottom-right, army bar above selection, resources top |
| Phone landscape | Height under 500 CSS px | Minimap top-left (collapsible), command panel bottom-right as a thumb arc, army bar bottom-left, selection as a thin strip top-centre, mode buttons on the left edge |
| Phone portrait | Width under 500 CSS px, portrait | Battlefield top two thirds; bottom third is a tabbed tray (Army, Commands, Faction, Map). Playable, but a hint suggests rotating |
| Tablet and unfolded foldable | Between the above | Desktop arrangement with touch-sized controls and the mode buttons |
| Foldable, spanned across a vertical hinge | Two horizontal viewport segments | Battlefield on one segment; minimap, army bar, selection and command panels on the other. Nothing interactive under the hinge |
| Foldable, tabletop posture | Two vertical viewport segments | Battlefield on the top half; a full control deck on the bottom half |

### Foldable handling

- Treat fold and unfold as a resize: the canvas, camera frustum and layout
  update without reloading or losing state. The match auto-pauses for a
  moment during the transition in single-player.
- Use the Viewport Segments API and the `horizontal-viewport-segments` /
  `vertical-viewport-segments` media features and `env(viewport-segment-*)`
  variables where the browser supports them, and the Device Posture API
  where available. These are **progressive enhancements**: support varies by
  browser, so the Builder must check current support and feature-detect. The
  fallback is the size-based layouts above, which already work on both the
  cover screen and the inner screen.
- Respect `env(safe-area-inset-*)` for notches, punch-holes and rounded
  corners in every layout.

## 5. Camera

- Orthographic, fixed yaw and pitch. Pan is clamped to the map with a small
  overscroll.
- Zoom range: from about 25 m of ground across the screen width up to the
  whole map. Four named stops (Close, Battle, Theatre, Strategic) that the
  zoom rocker and keyboard step between; pinch and wheel are continuous.
- At Strategic zoom the view becomes an icon map (LOD L3) and remains fully
  interactive. Many phone players will issue most orders from Theatre zoom.
- Zoom focuses on the pointer or pinch centre. Pan has inertia on touch.

## 6. Menus and shell

- Main menu, skirmish setup (map, factions, AI difficulty, scale tier),
  settings, tutorial select, replays, bench.
- Settings: quality preset, scale tier, frame-rate cap, audio volumes,
  control remapping, edge scroll, haptics, colour-blind team palettes, UI
  scale, reduced motion.
- **PWA:** manifest and service worker so the game installs to the home
  screen, launches fullscreen in landscape and runs offline after first
  load.
- Request fullscreen and attempt orientation lock on match start on phones,
  falling back silently where unsupported (notably iOS Safari, where the
  installed PWA is the fullscreen path).
- Auto-pause single-player when the page is hidden or loses focus.

## 7. Accessibility and readability

- Team colour is never the only signal: banners carry a shape per player.
- Three colour-blind-safe team palettes.
- UI scale from 80% to 140%.
- All HUD buttons are real `<button>` elements with labels; menus are
  keyboard navigable.
- Reduced-motion setting removes camera shake and screen flashes.

## 8. Test matrix

Playwright runs input and layout tests against these emulated profiles on
every PR that touches `input/` or `ui/`: desktop 1920 by 1080 with mouse,
phone landscape 844 by 390 with touch, phone portrait 390 by 844 with touch,
tablet 1180 by 820 with touch, foldable inner 884 by 1104 with touch, and
the same foldable with two viewport segments emulated where the test browser
allows.

Emulation does not replace hardware. Milestones M4, M6 and M9 end with a
manual check on at least one real phone, and one real foldable if available;
the Builder lists exactly what to try in the PR.
