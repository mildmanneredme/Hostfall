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
  const banned: [string, string][] = [
    ['Math.random', 'export const x = Math.random();'],
    ['Math.sin', 'export const x = Math.sin(1);'],
    ['Math.cos', 'export const x = Math.cos(1);'],
    ['Math.atan2', 'export const x = Math.atan2(1, 2);'],
    ['Math.pow', 'export const x = Math.pow(2, 3);'],
    ['Math.exp', 'export const x = Math.exp(1);'],
    ['Math.log', 'export const x = Math.log(2);'],
    ['** operator', 'export const x = 2 ** 3;'],
    ['Date.now', 'export const x = Date.now();'],
    ['new Date', 'export const x = new Date();'],
    ['performance.now', 'export const x = performance.now();'],
    ['setTimeout', 'setTimeout(() => {}, 1);'],
    ['async function', 'export async function f() {}'],
    ['await', 'export const f = async () => { await 1; };'],
    ['Promise', 'export const p = Promise.resolve(1);'],
    ['for...in', 'export function f(o: object) { for (const k in o) { void k; } }'],
    ['Object.keys', 'export const k = Object.keys({});'],
    ['Float32Array state', 'export const a = new Float32Array(4);'],
    ['window', 'export const w = window;'],
    ['document', 'export const d = document;'],
  ];

  it.each(banned)('rejects %s', async (_name, code) => {
    const ids = await ruleIds(SIM, code);
    expect(ids.length).toBeGreaterThan(0);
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
});
