# A-T19: production panel and resource bar

Two HUD pieces for the sandbox's economy, built on the theme tokens and driven by signals that
app/ fills in (`src/ui/hud/productionState.ts`):

- **Resource bar** (top centre): the local seat's Flux and Command Points (`CP used/cap`, amber when
  full), plus a "Seat N" switch button when one device commands both seats (`twoSeats`). Hidden
  where the economy is not running. Display only, except the seat button.
- **Production panel** (the squad panel's slot, above the touch HUD): the selected structure's name
  and state (Building 42%, Badly damaged, No supply link, Training N, Ready), one Train button per
  unit it offers (name, Flux cost, CP; disabled until the structure is finished and the unit is
  available), and Cancel and Rally. On a phone (max 640 px) it sits above the order buttons.
  The squad panel gives way while a structure is selected.

Buttons call `productionActions.train(structure, unitType)`, `.cancel(structure)`,
`.rally(structure)` (arms a rally point: the next ground tap sets it) and `.seat(player)`; app/ turns
them into the intents (`train`, `cancelTrain`, `rally`, `seat`). Every control is at least 44 CSS px.

`e2e/production.spec.ts` checks, at 390x844, 844x390 and 1280x720, that both pieces fit, stay clear
of the order buttons, mode buttons, settings button and minimap, have finger-sized controls, and call
the actions; and that a disabled button does nothing. The sandbox scenario supplies real economy
numbers.

- `production-phone.jpg`, `production-desk.jpg`: the panel fed a Muster Hall (software GL; the debug
  stats block at top left is the `?debug` overlay the e2e needs, not the player's FPS chip).

## Not done

- Wiring in app/ (Builder): fill `selectedStructure` from the snapshot and structure selection, set
  `productionActions`, `localSeat` and `twoSeats`.
- A Halt button for Convoys, queue contents beyond a count, and rally-point markers on the map.
