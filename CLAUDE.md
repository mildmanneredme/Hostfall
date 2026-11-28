# Hostfall: standing rules for every session

Hostfall is a browser RTS on three.js with squad-level control and battles of
up to 10,000 soldiers on phones, foldables and desktops. The plan lives in
`docs/`. Start with `README.md`.

## Before you write code

1. Read the task brief you were given, then the docs it lists.
2. Read `docs/08-workflow.md` for your role (Builder or Reviewer).
3. Do one task from `docs/07-build-plan.md` per pull request. Do not start
   the next task.

## Hard rules

- **Simulation is deterministic.** Under `src/sim/`: integer state in typed
  arrays only; no `Math.random`, no wall-clock time, no
  `Math.sin/cos/tan/atan2/pow/exp/log`, no async, no unordered iteration. Use
  `sim/core/fixed.ts` and `sim/core/rng.ts`.
- **Boundaries.** `src/sim/` never imports three.js, DOM, `render`, `ui`,
  `input` or `app`. `render`, `ui` and `input` use only the type contracts in
  `sim/commands.ts` and `sim/snapshot.ts`. Game rules never run on the main
  thread.
- **Scale.** Never create an object, mesh or DOM node per soldier. Units are
  instanced. No allocation inside the sim tick or the render loop.
- **Squads are the unit of control.** No feature may require selecting or
  ordering a single soldier.
- **Budgets are requirements.** See `docs/04-performance.md`. Measure with
  `/bench` or the Vitest bench and report numbers. If a budget cannot be met,
  stop and say so; do not shrink the benchmark.
- **Every device.** Input logic depends on Intents, not on mouse or touch
  events. Touch targets are at least 44 CSS px. No hover-only features.
- **Original work only.** Do not copy factions, units, names, art, audio or
  maps from any existing game. Third-party assets must be licensed and
  recorded.
- **Check library docs.** Dependency versions are pinned in
  `docs/versions.md`. Verify three.js APIs against that version's
  documentation rather than from memory.
- **Be honest in PRs.** Say what was run, what was only emulated and what
  could not be verified. Real-device results cannot be produced from a cloud
  container.

## If the plan is wrong

Stop and raise it. Changing design, architecture or budgets is a docs-only
PR approved by the product owner, recorded in `docs/decisions.md`.

## Commands (available after M0)

```
npm run dev         start the dev server
npm run build       production build
npm run typecheck   TypeScript, no emit
npm run lint        ESLint including boundary and determinism rules
npm test            Vitest unit and determinism tests
npm run bench       Vitest sim benchmarks against bench/baseline.json
npm run e2e         Playwright smoke, input and layout tests
npm run match       headless AI-versus-AI match (from M8)
```
