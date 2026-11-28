/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importGlbUnit } from './gltf/importGlb';
import { loadUnitModels, parseUnitManifest } from './manifest';
import { UNIT_TYPES } from './unitTypes';

const SAMPLE = resolve(import.meta.dirname, '../../../public/assets/units/sample-soldier.glb');

function bytes(path: string): ArrayBuffer {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

describe('the sample .glb', () => {
  it('imports to the triangle budgets with team, metal and glow material classes', async () => {
    const set = await importGlbUnit(bytes(SAMPLE), { yawDegrees: 180 });
    expect(set.report.sourceTriangles).toBeGreaterThan(3000);
    expect(set.report.triangles.l0).toBeLessThanOrEqual(300);
    expect(set.report.triangles.l1).toBeLessThanOrEqual(80);
    expect(set.report.triangles.proxy).toBeLessThanOrEqual(40);
    expect(set.report.materials['team_coat']).toBe('cloth + team mask');
    expect(set.report.materials['helmet_metal']).toBe('metal');
    expect(set.report.materials['lantern_glow']).toBe('glow');
    const maskCovered = Array.from(
      { length: set.l1.vertexCount },
      (_, v) => set.l1.surf[v * 2]!,
    ).filter((m) => m > 0.5).length;
    expect(maskCovered).toBeGreaterThan(0);
  });
});

describe('the unit manifest', () => {
  it('keeps only well-formed entries', () => {
    expect(
      parseUnitManifest({
        units: { a: { glb: 'a.glb', height: 2 }, b: { height: 1 }, c: null, d: { glb: 3 } },
      }),
    ).toEqual({ units: { a: { glb: 'a.glb', height: 2 } } });
    expect(parseUnitManifest(null)).toEqual({ units: {} });
  });

  it('swaps listed types, leaves the rest, and reports failures without throwing', async () => {
    const swapped: number[] = [];
    const files = new Map<string, ArrayBuffer>([['http://x/assets/sample.glb', bytes(SAMPLE)]]);
    const manifest = {
      units: {
        'compact-rifle': { glb: 'sample.glb', yawDegrees: 180 },
        'skein-crew': { glb: 'missing.glb' },
        'nope-type': { glb: 'sample.glb' },
      },
    };
    const fetchFn = (async (url: string) => {
      if (url.endsWith('manifest.json')) return new Response(JSON.stringify(manifest));
      const file = files.get(url);
      return file ? new Response(file) : new Response('', { status: 404 });
    }) as unknown as typeof fetch;
    const report = await loadUnitModels(
      { setUnitAssets: (index) => void swapped.push(index) },
      'http://x/assets/manifest.json',
      fetchFn,
    );
    expect(report.loaded).toEqual(['compact-rifle']);
    expect(report.failed.map((f) => f.name).sort()).toEqual(['nope-type', 'skein-crew']);
    expect(swapped).toEqual([UNIT_TYPES.findIndex((t) => t.name === 'compact-rifle')]);
  });

  it('treats a missing manifest as all-procedural', async () => {
    const fetchFn = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    const report = await loadUnitModels(
      { setUnitAssets: () => undefined },
      'http://x/m.json',
      fetchFn,
    );
    expect(report).toEqual({ loaded: [], failed: [] });
  });
});
