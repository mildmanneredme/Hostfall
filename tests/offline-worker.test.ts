import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { offlineWorker } from '../vite.config';

function build(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'hf-sw-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  const plugin = offlineWorker() as unknown as {
    configResolved(c: { root: string; build: { outDir: string } }): void;
    closeBundle(): void;
  };
  plugin.configResolved({ root: dir, build: { outDir: '.' } });
  plugin.closeBundle();
  return readFileSync(join(dir, 'sw.js'), 'utf8');
}

const GAME = {
  'index.html': '<html>',
  'manifest.webmanifest': '{}',
  'assets/main-abc.js': 'main',
  'assets/main-abc.js.map': 'map',
  'assets/bench-1.js': 'bench',
  'assets/unitLab-1.js': 'lab',
  'assets/warden-lofi-c1-1.glb': 'glb',
  'assets/lab/halden-bastion-1.glb': 'glb',
  'assets/lab/skein-queen-2.jpg': 'jpg',
  'assets/units/manifest.json': '{}',
  'assets/units/sample-soldier.glb': 'glb',
  'bench/index.html': 'bench page',
  'nav/index.html': 'nav page',
  'unit-lab/index.html': 'lab page',
};

describe('offline worker plugin', () => {
  const sw = build(GAME);
  it('precaches the game and leaves the dev pages and maps out', () => {
    for (const f of ['./', './index.html', './manifest.webmanifest', './assets/main-abc.js']) {
      expect(sw).toContain(`"${f}"`);
    }
    for (const f of [
      '.map',
      'bench',
      'nav/',
      'unit-lab',
      'unitLab',
      'warden',
      'sample-',
      'assets/lab/',
    ]) {
      expect(sw).not.toContain(f + (f === '.map' ? '"' : ''));
    }
    expect(sw).toContain('assets/units/manifest.json');
  });
  it('fills every placeholder', () => {
    expect(sw).not.toContain('__VERSION__');
    expect(sw).not.toContain('__PRECACHE__');
  });
  it('versions by content: same files same version, a changed file a new one', () => {
    const version = (s: string) => /const VERSION = '([0-9a-f]+)'/.exec(s)?.[1];
    expect(version(build(GAME))).toBe(version(sw));
    expect(version(build({ ...GAME, 'assets/main-abc.js': 'changed' }))).not.toBe(version(sw));
  });
});
