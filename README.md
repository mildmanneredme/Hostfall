# Hostfall (working title)

A browser real-time strategy game built on three.js. Three highly asymmetric
factions, squad-level control, battles of up to 10,000 soldiers, modern 3D art
seen through a classic fixed top-down RTS camera, playable on phones, foldables
and desktops.

**Status: milestone M0 (scaffold) in progress.** The project scaffold exists;
see [docs/07-build-plan.md](docs/07-build-plan.md) for the next task.

## Getting started

Requires Node 22.12 or newer. Exact dependency versions are in
[docs/versions.md](docs/versions.md).

```
npm ci
npm run dev         start the dev server
npm run build       typecheck and production build
npm run typecheck   TypeScript, no emit (app and sim configs)
npm run lint        ESLint including boundary and determinism rules
npm test            Vitest
npm run e2e         Playwright smoke test (run npm run build first)
npm run bundle-size gzipped entry bundle against bundle-budget.json
```

## Read in this order

| Doc | What it settles |
| --- | --- |
| [01 Game design](docs/01-game-design.md) | Pillars, match structure, squads, combat rules, economy, win conditions |
| [02 Factions](docs/02-factions.md) | The three launch factions, their mechanics and rosters |
| [03 Technical architecture](docs/03-technical-architecture.md) | Stack, module boundaries, simulation, rendering, data contracts |
| [04 Performance](docs/04-performance.md) | Budgets, reference devices, techniques, how performance is measured and gated |
| [05 Input and UI](docs/05-input-and-ui.md) | Controls for touch and desktop, responsive HUD, foldables |
| [06 Art and audio](docs/06-art-and-audio.md) | Visual direction, asset pipeline, placeholder strategy |
| [07 Build plan](docs/07-build-plan.md) | Milestones M0 to M13 broken into reviewable tasks with acceptance criteria |
| [08 Workflow](docs/08-workflow.md) | How a Builder executes a task and how a Reviewer reviews it |
| [09 Open decisions](docs/09-open-decisions.md) | Choices that belong to the product owner, with the defaults the plan assumes |

[CLAUDE.md](CLAUDE.md) holds the standing rules every Builder and Reviewer
session must follow. Read it before touching code.

## The game in one paragraph

You command an army as squads, not as individuals. A squad is the smallest
thing you can select, so a hundred-squad army is a few thousand soldiers on
screen and still controllable with a thumb. Each faction breaks a different
rule of the genre: the Halden Compact fights as a supplied, formed-up army
whose strength is its logistics; the Skein is a tide you steer by painting
currents rather than by giving orders; the Kilnborn are a handful of
constructs that run on heat and get stronger and more fragile the longer they
fight. Matches last 10 to 20 minutes.

## Originality

Hostfall is an original game. Faction names, units, mechanics, art and audio
must be our own. Do not copy the factions, units, names, art, maps or look of
any existing game.
