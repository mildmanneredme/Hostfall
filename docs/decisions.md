# Decisions

Dated one-paragraph records of changes to design, architecture or budgets.
Newest first. See [08-workflow.md](08-workflow.md) "Changing the plan".

## 2026-11-28: Entry bundle budget set to 250 KB gzipped

M0-T2 needed a number for the bundle-size gate and the performance doc gave
only the 6 MB total download. The Builder chose 250 KB gzipped for the entry
script and its modulepreloads: three.js core is roughly 150 to 170 KB
gzipped, which leaves room for Preact, signals and the app shell. The Reviewer
judged it reasonable. Assets, workers and textures are outside this budget and
covered by the 6 MB download figure. Revisit at the M1 gate, when the real
renderer is in.
