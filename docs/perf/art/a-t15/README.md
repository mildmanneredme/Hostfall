# A-T15: HUD panels on the theme tokens

`hud-phone.jpg` (390x844) and `hud-desk.jpg` (1280x720): squad info panel (bottom left) and the
minimap frame (top right under the touch HUD's settings button, empty slot) in the real build with `?debug`. The panel sits above the touch HUD's mode buttons (two rows on a narrow phone); `e2e/hud.spec.ts` checks neither panel overlaps the touch HUD clusters or each other at 390x844, 844x390 and 1280x720. The debug stats overlay
(top left, `?debug` only) overlaps the minimap on a phone; it is not part of the shipped HUD.
Software GL; no frame times claimed.
