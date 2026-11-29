# A-T14: banner health, combat VFX

Emulated only: headless Chromium, software GL, cloud container.

## Squad banners show health (and morale)
`banner-health.jpg`: four banner crops from a Battle-zoom shot, enlarged 8x. Left pair: real values
(full squads, green bar). Right pair: the same banners with the health forced to 0.35 to 0.95 in the
shader purely to show the bar (it is not game data).

- The unit renderer sets each banner's health to soldiers standing over the most that squad has had
  since it appeared (`standPeak`), read from the snapshot's soldier section. A squad absent from
  the previous snapshot starts again, so a recycled squad id does not inherit an old peak.
- The cloth draws a dark track with a fill: green above half, amber, then red.
- **Morale is not in the snapshot.** The banner already tints towards grey as morale falls
  (`aMeta.w`), but the unit renderer writes 1.0 until the snapshot carries a morale field. That is a
  `sim/snapshot.ts` change for the Builder.
- At Battle zoom the bar is about 2 px tall: readable up close, not at a glance from far away. The
  glanceable readout at long range belongs to the HUD and the L3 icons.

## Hit and death VFX
`combat-vfx.jpg`: hand-emitted bursts on Medium: from left to right, Compact, Skein (teal spores) and
Kilnborn (embers); sparks (the hits) and dust puffs (the deaths). The clock runs at 4 fps, so the
sparks are mostly gone by the shot.

`fx.hit(x, z, dirX, dirZ, faction, now)` throws 5 sparks along the blow with a faction accent
(2 spores or embers). `fx.death(x, z, faction, now)` throws 4 dust puffs and a 4-particle burst
(Skein spores, Kilnborn embers, Compact sparks). Two new kinds join the same pool and the same
draw call: `spark` (HDR white-gold, falls fast) and `puff` (pale dust, grows). Both allocate
nothing, use the deterministic counter hash and never grow the pool; a full ring overwrites the
oldest particle, so a big fight cannot exceed the preset budget.

The Builder wires these to combat events in M5.

## Not done
- No real-device cost; software GL only. A big fight emits up to 15 particles per hit-and-death
  pair; the 500 (Low), 1,500 and 4,000 budgets bound the cost.
- Banner bar legibility at far zoom (see above).

## A-T16: feeding the sim's events to these effects

`createFxFeed(stage.fx, stage.units.squads)` (`src/render/fx/fxFeed.ts`) turns one snapshot's
combat events into effects: a Shot gives the volley direction, the Hit after it sprays sparks
back along it in the defender's faction style, a Death bursts in the victim's faction style, a
ShellImpact is a ring of sprays plus a burst. Call `fxFeed.apply(reader, now / 1000)` right after
`stage.units.applySnapshot(...)` in the snapshot handler (the squad table must be current). Unit
tests cover the mapping. Not seen on screen: in software GL the two armies had not reached
contact in the time measured, so the look of real combat is on the device run list.
