# 09 Open decisions

Choices that belong to the product owner. The plan proceeds on the default in
each row until told otherwise. None of these blocks M0 to M6.

| # | Decision | Default the plan assumes | Why this default | Latest point to change cheaply |
| --- | --- | --- | --- | --- |
| 1 | Single-player or multiplayer first | Single-player against AI first; online multiplayer after launch (M13) | Gets a playable game soonest and needs no server. The simulation is built deterministic and command-driven from M2, so multiplayer is an addition, not a rewrite | Before M8. Moving it earlier adds a relay server and lobby before the factions exist |
| 2 | Factions at launch | Three: Halden Compact, Skein, Kilnborn. First playable (M8) has only the Compact | Three is the minimum for real asymmetry and a matchup triangle; each further faction costs roughly one milestone plus balance | Any time; factions are plug-ins |
| 3 | Game name | "Hostfall" as a working title | Needed a name for the repository. Not checked for trademark or domain availability | Before public release |
| 4 | Final art | Ship on polished procedural art generated in code; pipeline ready for real models | No dependency on an artist or asset purchase. A coding agent cannot produce production-quality character models | Before M12-T2 |
| 5 | Reference devices for sign-off | Classes listed in the performance doc | Concrete devices the owner can actually test on are better than classes | Before the M1 gate |
| 6 | Scale ceiling | 10,000 soldiers total on desktop, 5,000 on mid-range phones, 2,500 on low-end | Ambitious but achievable with the chosen techniques; confirmed or revised by the M1 and M3 gates | At the M1 and M3 gates |
| 7 | Phone orientation | Landscape-first; portrait is playable with a reduced tray layout | An RTS needs width; portrait is supported so the game is never blocked | Before M6 |
| 8 | Hosting | Vercel static site (decided 2026-11-28, see decisions.md) | Product owner's choice; preview deploys per PR; nothing in the design needs special headers | Any time |
| 9 | Monetisation and accounts | None. No accounts, no analytics, no ads | Not requested. Adding analytics has privacy implications that should be an explicit choice | Any time |
| 10 | Repository visibility and licence | Private, no licence file | Safest default for an unreleased product | Any time |

## Known risks

| Risk | Mitigation in the plan |
| --- | --- |
| Rendering budget missed on phones | M1 is a spike with a hard gate before anything depends on it; LOD and scale tiers are the release valves |
| Simulation tick too slow at 10,000 soldiers in JavaScript | Squad-level algorithms, staggering, zero allocation; M3 and M5 gates. Fallback: move hot loops to WebAssembly behind the same data layout, or lower the War tier |
| Determinism breaks silently | Lint bans, state-hash test in CI from M2, hash shown in the debug overlay |
| Asymmetric factions are hard to balance | Headless match runner from M8; balance by outcome curves; data-only tuning |
| Skein indirect control feels unresponsive | Prototype Currents early in M10-T3 with a playtest before building the rest of the faction |
| Touch controls feel worse than mouse | Squad-level targets, Intent layer shared across devices, device checks at M4, M6 and M9 |
| Foldable APIs differ between browsers | Feature-detect; size-based layouts are the baseline |
| A Builder drifts from the architecture | Lint-enforced boundaries, per-task review against a fixed checklist, small tasks |
| Scope: three factions, AI, tutorial | First playable at M8 with one faction is a shippable demo if priorities change |
