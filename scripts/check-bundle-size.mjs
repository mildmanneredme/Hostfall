// Fails when the gzipped entry bundle exceeds the budget in bundle-budget.json.
// Usage: node scripts/check-bundle-size.mjs [distDir]
// BUNDLE_BUDGET_KB overrides the budget (used to prove the check can fail).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** Entry JS files referenced by index.html: the module script and modulepreloads. */
export function entryFiles(html) {
  const found = new Set();
  const re = /<(?:script|link)\b[^>]*>/g;
  for (const tag of html.match(re) ?? []) {
    const isEntry = /type="module"/.test(tag) || /rel="modulepreload"/.test(tag);
    const src = /(?:src|href)="([^"]+\.js)"/.exec(tag);
    if (isEntry && src?.[1]) found.add(src[1].replace(/^\.\//, '').replace(/^\//, ''));
  }
  return [...found].sort();
}

export function measure(distDir) {
  const html = readFileSync(join(distDir, 'index.html'), 'utf8');
  const files = entryFiles(html);
  if (files.length === 0) throw new Error(`No entry scripts found in ${distDir}/index.html`);
  let bytes = 0;
  for (const f of files) bytes += gzipSync(readFileSync(join(distDir, f))).length;
  return { files, bytes };
}

export function check(distDir, budgetKB) {
  const { files, bytes } = measure(distDir);
  const kb = bytes / 1024;
  return { ok: kb <= budgetKB, kb, budgetKB, files };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ?? 'dist';
  const budget = process.env.BUNDLE_BUDGET_KB
    ? Number(process.env.BUNDLE_BUDGET_KB)
    : JSON.parse(readFileSync('bundle-budget.json', 'utf8')).entryGzipKB;
  const r = check(dist, budget);
  console.log(
    `Entry bundle ${r.kb.toFixed(2)} KB gzipped, budget ${r.budgetKB} KB (${r.files.join(', ')})`,
  );
  if (!r.ok) {
    console.error('Bundle size budget exceeded.');
    process.exit(1);
  }
}
