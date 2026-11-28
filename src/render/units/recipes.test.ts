import { describe, expect, it } from 'vitest';
import { FACTIONS, UNIT_ROLES } from './recipes';
import { buildShadowAsset, buildUnitAsset, UNIT_TYPE_COUNT, UNIT_TYPES } from './unitTypes';
import { teamCoverage } from './teamCoverage.testutil';
import { MATERIAL_GLOW, type UnitAsset } from './vat';

const L0_TRIANGLES = 800;
/** Art doc section 3 allows L1 up to 150; the Medium pan budget (600k with the shadow pass) needs about half. */
const L1_TRIANGLES = 80;
const MIN_TEAM_COVERAGE = 0.3;
interface Extent {
  glow: number;
  height: number;
  width: number;
  length: number;
}

const triangles = (a: UnitAsset): number => a.indices.length / 3;

describe('faction unit types', () => {
  it('has every role of every faction, within the snapshot type limit', () => {
    expect(UNIT_TYPE_COUNT).toBe(FACTIONS.length * UNIT_ROLES.length);
    expect(UNIT_TYPE_COUNT).toBeLessThanOrEqual(16);
    expect(UNIT_TYPES[0]!.faction).toBe('compact');
    expect(new Set(UNIT_TYPES.map((t) => t.name)).size).toBe(UNIT_TYPE_COUNT);
  });

  for (const type of UNIT_TYPES) {
    describe(type.name, () => {
      const l0 = buildUnitAsset(type, 0);
      const l1 = buildUnitAsset(type, 1);

      it('stays within the triangle budgets and the frame budget', () => {
        expect(triangles(l0)).toBeLessThanOrEqual(L0_TRIANGLES);
        expect(triangles(l1)).toBeLessThanOrEqual(L1_TRIANGLES);
        expect(triangles(l1)).toBeLessThan(triangles(l0));
        for (const a of [l0, l1])
          for (const clip of a.clips) expect(clip.frames).toBeLessThanOrEqual(16);
      });

      it('has finite data, unit normals, valid masks and classes', () => {
        for (const a of [l0, l1]) {
          expect(a.colours.length).toBe(a.vertexCount * 3);
          expect(a.surf.length).toBe(a.vertexCount * 2);
          expect(a.frames.every(Number.isFinite)).toBe(true);
          expect(Math.max(...a.indices)).toBeLessThan(a.vertexCount);
          for (let v = 0; v < a.vertexCount; v++) {
            expect(a.surf[v * 2]!).toBeGreaterThanOrEqual(0);
            expect(a.surf[v * 2]!).toBeLessThanOrEqual(1);
            expect([0, 1, 2, 3]).toContain(a.surf[v * 2 + 1]);
            const len = Math.hypot(a.normals[v * 3]!, a.normals[v * 3 + 1]!, a.normals[v * 3 + 2]!);
            expect(len).toBeCloseTo(1, 4);
          }
        }
      });

      it('has a shadow proxy of a few dozen triangles on the same clips', () => {
        const proxy = buildShadowAsset(type);
        expect(triangles(proxy)).toBeLessThanOrEqual(40);
        expect(proxy.clips).toEqual(l1.clips);
        expect(proxy.frames.every(Number.isFinite)).toBe(true);
      });

      it('winds every triangle outwards (face normal agrees with the vertex normals)', () => {
        for (const a of [l0, l1]) {
          let bad = 0;
          for (let t = 0; t < a.indices.length; t += 3) {
            const [i, j, k] = [a.indices[t]!, a.indices[t + 1]!, a.indices[t + 2]!];
            const p = (v: number, c: number): number => a.positions[v * 3 + c]!;
            const e1 = [p(j, 0) - p(i, 0), p(j, 1) - p(i, 1), p(j, 2) - p(i, 2)] as const;
            const e2 = [p(k, 0) - p(i, 0), p(k, 1) - p(i, 1), p(k, 2) - p(i, 2)] as const;
            const n = [
              e1[1] * e2[2] - e1[2] * e2[1],
              e1[2] * e2[0] - e1[0] * e2[2],
              e1[0] * e2[1] - e1[1] * e2[0],
            ] as const;
            if (Math.hypot(...n) < 1e-9) continue;
            const avg = [0, 1, 2].map(
              (c) => a.normals[i * 3 + c]! + a.normals[j * 3 + c]! + a.normals[k * 3 + c]!,
            );
            if (n[0] * avg[0]! + n[1] * avg[1]! + n[2] * avg[2]! <= 0) bad++;
          }
          expect(bad).toBe(0);
        }
      });

      it('shows the team on at least 30% of the silhouette from the game camera', () => {
        for (const a of [l0, l1]) {
          for (let h = 0; h < 8; h++) {
            const { mask, area } = teamCoverage(a, (h * Math.PI) / 4);
            expect(area).toBeGreaterThan(100);
            expect(mask / area).toBeGreaterThanOrEqual(MIN_TEAM_COVERAGE);
          }
        }
      });
    });
  }

  it('gives Skein and Kilnborn glowing parts, and the three silhouettes differ', () => {
    const extents = FACTIONS.map((f) => {
      const a = buildUnitAsset(
        UNIT_TYPES.find((t) => t.faction === f && t.role === 'rifle')!,
        0,
      );
      let glow = 0;
      let height = 0;
      let width = 0;
      let length = 0;
      for (let v = 0; v < a.vertexCount; v++) {
        if (a.surf[v * 2 + 1] === MATERIAL_GLOW) glow++;
        height = Math.max(height, a.positions[v * 3 + 1]!);
        width = Math.max(width, Math.abs(a.positions[v * 3]!));
        length = Math.max(length, Math.abs(a.positions[v * 3 + 2]!));
      }
      return { glow, height, width, length };
    });
    const [compact, skein, kiln] = extents as [Extent, Extent, Extent];
    expect(compact.glow).toBe(0);
    expect(skein.glow).toBeGreaterThan(0);
    expect(kiln.glow).toBeGreaterThan(0);
    // Skein is low and long, Kilnborn broad, Compact upright and narrow.
    expect(skein.height).toBeLessThan(compact.height * 0.7);
    expect(skein.length).toBeGreaterThan(skein.height * 0.5);
    expect(kiln.width).toBeGreaterThan(compact.width * 1.2);
  });
});
