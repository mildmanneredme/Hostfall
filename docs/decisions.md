# Decisions

Dated one-paragraph records of changes to design, architecture or budgets.
Newest first. See [08-workflow.md](08-workflow.md) "Changing the plan".

## 2026-11-28: Snapshots carry a stable soldier uid; the renderer pairs by uid

The PR #7 review (M1-T2) found that the renderer paired soldiers between two
snapshots by their index within a unit type. That works for the M1 mover but
breaks with the M2 sim: snapshots hold only visible soldiers and the world
swap-removes dead soldiers, so any death or soldier crossing the fog edge
would either snap a whole unit type for a tick or blend unrelated soldiers
across the map, which in a battle disables interpolation. Architecture 4.2
now gives each soldier a uid from a FIFO ring, the snapshot's spare `pad`
field becomes `uid` (still 20 bytes), a `fresh` flag marks a soldier's first
snapshot, and 4.5 specifies uid-based pairing with snap on gap. Section 3 is
reworded: `sim/snapshot.ts` and `sim/commands.ts` may hold dependency-free
encode and decode, not only types, which is what M1-T2 already required. The
M1 renderer and mover are updated in a small follow-up PR straight after this
one; M2-T2 and M2-T4 carry the sim and worker side.

## 2026-11-28: Entry bundle budget set to 250 KB gzipped

M0-T2 needed a number for the bundle-size gate and the performance doc gave
only the 6 MB total download. The Builder chose 250 KB gzipped for the entry
script and its modulepreloads: three.js core is roughly 150 to 170 KB
gzipped, which leaves room for Preact, signals and the app shell. The Reviewer
judged it reasonable. Assets, workers and textures are outside this budget and
covered by the 6 MB download figure. Revisit at the M1 gate, when the real
renderer is in.

## 2026-11-28: Host on Vercel, retire the GitHub Pages deploy

The product owner asked to deploy through Vercel and imported the repository there.
`vercel.json` (PR 16) sets the Vite build, the `dist` output and a redirect from
`/bench` to `/bench/`. The GitHub Pages deploy job is removed from `ci.yml`; the `check`
job still gates every PR. Vercel deploys come from its own Git integration, so CI no longer
publishes anything. Docs 03 and 09 now name Vercel. The relative Vite `base` stays, so the
build still works from any static host path.

## 2026-11-28: L2 impostors start at 4 px

Device runs showed a portrait phone at the Battle zoom stop (80 m across) renders a 5.3 px soldier,
which the 6 px L2 floor turned into squad icons only. docs/04 says L2 impostors at default battle
zoom on mobile, so the L2 floor is now 4 px (Standard and Mobile floor) and 3.5 px (High). Zoom
stop definitions are unchanged. `/bench` gained `lod=0..3` to force a level for measurement.
Decided by the Builder under the product owner's standing delegation (threshold tuning is part of M1-T6).
