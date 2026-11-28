# A-T10: UI theme

`hud-desktop.jpg` is the FPS overlay at 1280 px, `bench-panel-phone.jpg` the `/bench` result panel at 390 px wide (2x). Software GL, so the numbers in them are not representative.

## What it is
- **`src/ui/theme.css`**: art doc 1.9 as custom properties (`--hf-slate`, `--hf-panel` about `#0e1418` at 75%, `--hf-brass` `#c9a45c`, `--hf-parchment` `#ece4cf`, `--hf-label` `#a9a28f`, type scale, radius, gap, `--hf-touch: 44px`) and four building blocks: `.hf-panel` (translucent slate, hairline brass edge, light backdrop blur where supported), `.hf-label` (small capitals, wide tracking), `.hf-num` (tabular figures), `.hf-button` (at least 44 by 44 CSS px, brass hairline, pressed state).
- **Restyled**: the FPS overlay, the `/bench` panel (its inline CSS moved out of `bench/index.html` into `src/app/style.css`, using the tokens) and the `/nav` debug page. All three pages import the theme.
- **Fonts**: system stacks (a serif display stack for headings, system UI for the rest). The licensed display and UI faces are not chosen yet; when they are, they get self-hosted and recorded in `docs/asset-licences.md`.

## Checks
`e2e/theme.spec.ts` (7 tests): on a 390 px phone and a 1280 px desktop viewport, every visible button, link, input and focusable element on the bench page (ready and done states), the nav page and the game page is at least 44 by 44 CSS px; the theme tokens resolve and the FPS overlay draws in parchment on the panel.

## Not done
- No interactive HUD exists yet (the in-game controls land in M6), so the 44 px check covers the controls that exist today and will need extending as the HUD grows.
- The panel's backdrop blur was not seen on a device (software GL screenshot shows the translucent slate only).
- Display and UI font files are not chosen.
