import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * Lint fixture tests: each case lints a snippet as if it lived at `filePath`
 * and asserts that the architecture rules fire (or stay quiet). See
 * docs/03-technical-architecture.md sections 3 and 4.1.
 */
const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIds(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

const SIM = 'src/sim/core/fixture.ts';

describe('determinism rules in src/sim', () => {
  const P = 'no-restricted-properties';
  const G = 'no-restricted-globals';
  const S = 'no-restricted-syntax';
  const banned: [string, string, string][] = [
    ['Math.random', P, 'export const x = Math.random();'],
    ['Math.sin', P, 'export const x = Math.sin(1);'],
    ['Math.cos', P, 'export const x = Math.cos(1);'],
    ['Math.atan2', P, 'export const x = Math.atan2(1, 2);'],
    ['Math.pow', P, 'export const x = Math.pow(2, 3);'],
    ['Math.exp', P, 'export const x = Math.exp(1);'],
    ['Math.log', P, 'export const x = Math.log(2);'],
    ['** operator', S, 'export const x = 2 ** 3;'],
    ['**= operator', S, 'export let x = 2;\nx **= 3;'],
    ['Date.now', P, 'export const x = Date.now();'],
    ['new Date', G, 'export const x = new Date();'],
    ['performance.now', P, 'export const x = performance.now();'],
    ['setTimeout', G, 'setTimeout(() => {}, 1);'],
    ['async function', S, 'export async function f() {}'],
    ['await', S, 'export const f = async () => { await 1; };'],
    ['Promise', G, 'export const p = Promise.resolve(1);'],
    ['for...in', S, 'export function f(o: object) { for (const k in o) { void k; } }'],
    ['Object.keys', P, 'export const k = Object.keys({});'],
    ['Float32Array state', G, 'export const a = new Float32Array(4);'],
    ['window', G, 'export const w = window;'],
    ['document', G, 'export const d = document;'],
    ['globalThis.Math.random', G, 'export const x = globalThis.Math.random();'],
    ['self', G, 'export const x = self;'],
    ['dynamic import of sim', S, "export const x = import('../nav/grid');"],
    ['dynamic import, computed source', S, 'export const x = (n: string) => import(n);'],
  ];

  it.each(banned)('rejects %s with %s', async (_name, rule, code) => {
    expect(await ruleIds(SIM, code)).toContain(rule);
  });

  it('lets only worker.ts use self', async () => {
    expect(await ruleIds('src/sim/worker.ts', 'export const x = self;')).toEqual([]);
    expect(await ruleIds('src/sim/worker.ts', 'export const x = Math.random();')).toContain(
      'no-restricted-properties',
    );
  });

  it('accepts integer math, Math.trunc and typed arrays', async () => {
    const code = [
      'export const a = new Int32Array(4);',
      'export function f(x: number, y: number): number {',
      '  return Math.trunc(x / y) + Math.imul(x, y) + Math.min(x, y) + Math.abs(x);',
      '}',
      '',
    ].join('\n');
    expect(await ruleIds(SIM, code)).toEqual([]);
  });

  it('does not apply the determinism ban outside src/sim', async () => {
    expect(await ruleIds('src/render/fixture.ts', 'export const x = Math.random();')).toEqual([]);
  });

  it('relaxes the ban in sim tests but keeps import boundaries', async () => {
    expect(
      await ruleIds('src/sim/core/fixture.test.ts', 'export const t = performance.now();'),
    ).toEqual([]);
    expect(
      await ruleIds(
        'src/sim/core/fixture.test.ts',
        "import * as THREE from 'three';\nexport { THREE };",
      ),
    ).toContain('no-restricted-imports');
  });
});

describe('import boundaries', () => {
  const simBad: [string, string][] = [
    ['three', "import * as THREE from 'three';\nexport { THREE };"],
    [
      'three subpath',
      "import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';\nexport { OrbitControls };",
    ],
    ['preact', "import { h } from 'preact';\nexport { h };"],
    ['render', "import { x } from '../../render/camera';\nexport { x };"],
    ['render index', "import { x } from '../render';\nexport { x };"],
    ['ui', "import { x } from '../../ui/hud';\nexport { x };"],
    ['input', "import { x } from '../../input/intents';\nexport { x };"],
    ['app', "import { x } from '../../app/main';\nexport { x };"],
    ['bench', "import { x } from '../../bench/scene';\nexport { x };"],
    ['dotted path through render', "import { x } from './../../render/camera';\nexport { x };"],
    ['an npm package', "import x from 'lodash';\nexport { x };"],
    ['a Node built-in', "import fs from 'node:fs';\nexport { fs };"],
    ['a bare scoped package', "import x from '@scope/pkg';\nexport { x };"],
  ];

  it.each(simBad)('sim must not import %s', async (_name, code) => {
    expect(await ruleIds(SIM, code)).toContain('no-restricted-imports');
  });

  it('sim may import sim and data', async () => {
    const code =
      "import { a } from '../nav/grid';\nimport { b } from '../../data/units';\nexport { a, b };";
    expect(await ruleIds(SIM, code)).toEqual([]);
  });

  const nonSim = ['src/render/units/fixture.ts', 'src/input/fixture.ts', 'src/ui/fixture.ts'];

  it.each(nonSim)('%s must not import sim internals', async (file) => {
    const ids = await ruleIds(file, "import { w } from '../sim/core/world';\nexport { w };");
    expect(ids).toContain('no-restricted-imports');
  });

  it.each(nonSim)('%s may import the sim contracts', async (file) => {
    const code =
      "import type { Command } from '../sim/commands';\nimport { decode } from '../sim/snapshot';\nexport { decode };\nexport type { Command };";
    expect(await ruleIds(file, code)).toEqual([]);
  });

  it('data must not import runtime code', async () => {
    expect(
      await ruleIds('src/data/fixture.ts', "import { w } from '../sim/core/world';\nexport { w };"),
    ).toContain('no-restricted-imports');
  });

  it('data may import types and sibling data', async () => {
    const code =
      "import type { Unit } from '../sim/commands';\nimport { a } from './other';\nexport { a };\nexport type { Unit };";
    expect(await ruleIds('src/data/fixture.ts', code)).toEqual([]);
  });

  it('render, input and ui reject bypass paths and dynamic imports of sim internals', async () => {
    const cases = [
      "import { w } from './../sim/core/world';\nexport { w };",
      "import { w } from '../x/../sim/core/world';\nexport { w };",
      "export const w = import('../sim/core/world');",
      'export const w = (n: string) => import(n);',
    ];
    for (const code of cases) {
      const ids = await ruleIds('src/render/fixture.ts', code);
      expect(
        ids.some((id) => id === 'no-restricted-imports' || id === 'no-restricted-syntax'),
      ).toBe(true);
    }
  });

  it('render may dynamically import the sim contracts and its own modules', async () => {
    const code = "export const a = import('../sim/snapshot');\nexport const b = import('./other');";
    expect(await ruleIds('src/render/fixture.ts', code)).toEqual([]);
  });

  it('data rejects bypass paths and packages, even through subfolders', async () => {
    const bad = [
      "import { w } from './../sim/core/world';\nexport { w };",
      "import { w } from './sub/../../render/camera';\nexport { w };",
      "import x from 'lodash';\nexport { x };",
    ];
    for (const code of bad) {
      expect(await ruleIds('src/data/fixture.ts', code)).toContain('no-restricted-imports');
    }
  });

  it('data may import other data across subfolders', async () => {
    const code =
      "import { a } from '../factions';\nimport { b } from '../../data/units/x';\nexport { a, b };";
    expect(await ruleIds('src/data/units/fixture.ts', code)).toEqual([]);
  });

  it('sim and data tests and benches may import vitest but no other package', async () => {
    const files = ['src/sim/core/f.test.ts', 'src/sim/core/f.bench.ts', 'src/data/f.test.ts'];
    for (const file of files) {
      expect(await ruleIds(file, "import { it } from 'vitest';\nexport { it };")).toEqual([]);
      expect(await ruleIds(file, "import * as T from 'three';\nexport { T };")).toContain(
        'no-restricted-imports',
      );
    }
  });

  it('sim tests keep the layer bans', async () => {
    expect(
      await ruleIds(
        'src/sim/core/f.test.ts',
        "import { x } from '../../render/camera';\nexport { x };",
      ),
    ).toContain('no-restricted-imports');
  });

  it('data bans dynamic import', async () => {
    expect(
      await ruleIds('src/data/fixture.ts', "export const w = import('../sim/core/world');"),
    ).toContain('no-restricted-syntax');
  });
});
