# Versions

Exact pinned versions, recorded in M0-T1 on 2026-11-28 (latest stable on npm
at that date, except where noted). `package.json` pins them without ranges.
Update this file in the same PR as any version change.

**Before using any three.js API, read the documentation and migration guide
for the pinned three.js version. Do not rely on memory.**

| Package | Version | Role | Notes |
| --- | --- | --- | --- |
| node | 22.x (>= 22.12) | Runtime for tooling and CI | Required by Vite 8 |
| three | 0.187.0 | Rendering | First used in M0-T3 |
| @types/three | 0.187.0 | three.js types | Must match `three` |
| preact | 11.2.0 | UI | First used in M0-T3 |
| @preact/signals | 2.11.4 | UI state | First used in M0-T3 |
| vite | 8.4.0 | Build and dev server | |
| @preact/preset-vite | 2.10.6 | Vite plugin for Preact | Wired up in M0-T3 |
| typescript | 6.0.3 | Language | **Not 7.x**: `typescript-eslint` 8.74.0 supports `>=4.8.4 <6.1.0`. Move to 7 when typescript-eslint allows it |
| vitest | 5.1.2 | Unit tests and sim benchmarks | |
| eslint | 10.16.0 | Lint | Flat config in `eslint.config.js` |
| typescript-eslint | 8.74.0 | TypeScript lint rules | |
| prettier | 3.10.1 | Formatting | |
| @types/node | 22.20.7 | Node types for tooling and tests | Matches the Node major |
| @playwright/test | 1.65.1 | Smoke and input tests | Chromium installed in CI with `npx playwright install chromium` |

## Notes

- `three`, `preact` and `@preact/signals` are pinned now because the plan
  asks for all versions to be fixed in M0. Nothing imports them until M0-T3.
