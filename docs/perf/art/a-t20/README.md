# A-T20: ability buttons

`AbilityBar` shows one button per ability slot of the selected squads (Brace, Volley, Pack or Deploy).
Software-GL screenshots on desktop Chromium, not a real device. `abilities-phone.jpg` is 390x844.

Not done (app/ wiring): fill `SquadInfo.abilities` and set `abilityActions.use` in `main.ts`; until then the bar
does not appear in the game. With a mixed selection, Brace and Deploy toggle each squad rather than setting one
target state.
