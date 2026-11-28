# 08 Workflow

Three roles work on this repository. They are separate sessions and do not
share memory; **the repository is the only shared context.** Anything a later
session needs must be in the code, the docs or the PR.

| Role | Does | Does not |
| --- | --- | --- |
| **Planner** | Wrote these docs; revises them when a gate fails or the product owner changes direction | Write game code |
| **Builder** | Implements exactly one task from the build plan per PR | Change scope, budgets or design; merge its own PR |
| **Reviewer** | Reviews each PR against the plan and the checklist below; requests changes or approves | Rewrite the PR itself beyond trivial fixes it calls out |

The product owner assigns which model runs each role. The Builder is expected
to be a faster model and the Reviewer and Planner a stronger one, so docs and
task briefs are written to be followed literally, and reviews are expected to
catch design-level mistakes.

## Builder loop

1. Read `CLAUDE.md`, then the docs listed in the task brief. Read the code
   the task touches before writing any.
2. Create the branch named in the brief from the latest `main`.
3. Implement the deliverable. Write tests with the code, not after.
4. Run `npm run typecheck && npm run lint && npm test`, and the Playwright or
   bench commands relevant to the task.
5. Open a PR using the template below. Fill every section honestly; "not
   run" and "could not verify" are acceptable answers, invented results are
   not.
6. Respond to review. Push fixes as new commits (no force-push during
   review).

If the task cannot be done as written (a doc is wrong, a budget cannot be
met, a dependency is missing), **stop and say so in the PR or to the
coordinator.** Do not improvise a different design. A short PR that changes a
doc and explains why is a valid outcome of a task.

## Reviewer loop

1. Read the task brief and the docs it lists. Read the whole diff.
2. Check out the branch; run typecheck, lint, tests and the relevant bench.
3. Work through the checklist. Classify each finding:
   - **Blocker**: wrong behaviour, broken determinism, boundary violation,
     budget regression, missing acceptance criterion, missing tests.
   - **Should fix**: maintainability or clarity problems likely to cost later.
   - **Nit**: optional.
4. Request changes if there is any Blocker; otherwise approve. State in one
   paragraph what was verified by running it and what was only read.
5. If the review exposes a flaw in the plan itself, raise it for the Planner
   rather than asking the Builder to work around it.

## Definition of Done (every task)

- Acceptance criteria in the build plan are met and demonstrated by a test or
  by steps in the PR.
- Typecheck, lint and all tests pass in CI.
- New sim code has unit tests; new input or UI code has Playwright or
  component tests.
- Determinism, allocation and sim-bench gates pass (from M2 on).
- No budget in the performance doc regresses; if a number changed, the PR
  says by how much and why.
- Import boundaries hold. No new dependency without justification.
- Docs are updated in the same PR when behaviour or a contract changes.
- The game still runs: `/bench` loads, and from M8 a skirmish can be started
  and finished.

## Review checklist

**Scope**
- [ ] The PR does one task and nothing from later tasks.
- [ ] Every acceptance criterion is addressed.

**Simulation** (anything under `src/sim`)
- [ ] State is integer typed arrays; no floats stored, no forbidden math.
- [ ] No `Math.random`, wall-clock time, async, or unordered iteration.
- [ ] No allocation in tick paths: no `new`, literals, closures, spread,
      `map/filter/forEach`, string building.
- [ ] Per-soldier work is O(1); neighbour work goes through the spatial hash.
- [ ] Work that can be staggered or done per squad is.
- [ ] New systems are registered in the documented order and are
      faction-agnostic unless under `sim/factions`.
- [ ] Tests cover rules with table-driven cases; determinism test still passes.

**Rendering**
- [ ] No per-soldier or per-squad `Object3D`; everything repeated is instanced.
- [ ] Draw calls and triangles checked in `/bench` and within budget.
- [ ] No per-frame CPU work proportional to soldier count.
- [ ] Shader code is under `render/materials`; GPU resources are disposed.
- [ ] Renderer reads snapshots only.

**Input and UI**
- [ ] Logic depends on Intents, not on device events.
- [ ] Works with touch and mouse; hit targets are at least 44 px on touch.
- [ ] No hover-only affordances; safe areas and hinge respected.
- [ ] HUD updates come from UI deltas; no layout thrash in the frame loop.

**General**
- [ ] Names and structure match the architecture doc.
- [ ] No dead code, commented-out code or debug logging left in.
- [ ] Data changes pass the data validation test.
- [ ] Nothing copies names, art, audio or designs from an existing game.
- [ ] Third-party assets are licensed and recorded.

## Pull request template

Stored at `.github/pull_request_template.md` (added in M0-T1).

```
## Task
<ID and title from docs/07-build-plan.md>

## What changed
<Short description of the approach and the main files>

## Acceptance criteria
- [ ] <criterion> — how it was verified

## Performance
<Bench numbers before and after, or "not applicable". State the machine.>

## Not done / could not verify
<Anything skipped, emulated only, or needing a real device>

## Manual check steps
<Exact steps for a human, especially for device checks>

## Doc updates
<Docs changed in this PR, or "none">
```

## Branches and commits

- Branch per task: `m<milestone>-t<task>-<slug>`.
- Small, descriptive commits. Squash-merge to `main` with the task ID in the
  title, for example `M5-T3: damage resolution`.
- `main` always builds and deploys.

## Changing the plan

The docs are the source of truth and are expected to change. A change to
design, architecture or budgets is its own PR touching only `docs/`, opened
by the Planner (or by a Builder who hit a wall), and approved by the product
owner. Record the reason in `docs/decisions.md` as a dated one-paragraph
entry.
