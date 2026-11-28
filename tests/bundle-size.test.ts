import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { check, entryFiles } from '../scripts/check-bundle-size.mjs';

const HTML =
  '<script type="module" crossorigin src="./assets/index-a.js"></script>' +
  '<link rel="modulepreload" href="./assets/vendor-b.js">' +
  '<link rel="stylesheet" href="./assets/x.css">';

function fakeDist(): string {
  const dir = mkdtempSync(join(tmpdir(), 'hostfall-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), HTML);
  // Incompressible content so the gzipped size is about 20 KB.
  writeFileSync(join(dir, 'assets/index-a.js'), randomBytes(10 * 1024));
  writeFileSync(join(dir, 'assets/vendor-b.js'), randomBytes(10 * 1024));
  return dir;
}

describe('bundle size check', () => {
  it('finds the module script and modulepreloads only', () => {
    expect(entryFiles(HTML)).toEqual(['assets/index-a.js', 'assets/vendor-b.js']);
  });

  it('passes under budget and fails when the budget is lowered', () => {
    const dir = fakeDist();
    expect(check(dir, 100).ok).toBe(true);
    const low = check(dir, 1);
    expect(low.ok).toBe(false);
    expect(low.kb).toBeGreaterThan(15);
  });
});
