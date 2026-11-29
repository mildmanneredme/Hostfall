import { describe, expect, it } from 'vitest';
import { createDetailAtlas, DETAIL_LAYERS } from '../detail';
import { teamCoverage } from '../teamCoverage.testutil';
import { CLIP_COUNT, type UnitAsset } from '../vat';
import { PoseBuffer, Skeleton, bakeSkeleton } from './skeleton';
import { Rig } from '../kit';
import { WARDEN_GAME_REVISION, WARDEN_REVISIONS } from './wardenRev';
import {
  bakeWarden,
  buildWarden,
  buildWardenSet,
  setWardenUnwrap,
  wardenMotion,
  WARDEN_SKELETON,
} from './warden';
import { WARDEN_UNWRAP } from '../../../devtools/wardenUnwrap';

setWardenUnwrap(WARDEN_UNWRAP);

const tris = (a: UnitAsset): number => a.indices.length / 3;
const MAX_TEXTURE = 4096;

describe('skeleton bake', () => {
  it('moves a child vertex with its parent joint (positive x tips the top back to +z)', () => {
    const skeleton = new Skeleton([
      { name: 'a', parent: -1, pivot: [0, 1, 0] },
      { name: 'b', parent: 0, pivot: [0, 2, 0] },
    ]);
    const rig = new Rig<string>();
    rig.box([0.1, 0.1, 0.1], { role: 'b', at: [0, 3, 0] }, { colour: [1, 1, 1] });
    const asset = bakeSkeleton(
      rig,
      skeleton,
      (clip, _p, out: PoseBuffer) => {
        if (clip === 2) out.setRot(0, Math.PI / 2, 0, 0);
      },
      { groundBones: [] },
    );
    const attack = asset.clips[2]!;
    const o = attack.start * asset.vertexCount * 3;
    // The box centre (0, 3, 0) is 2 m above the parent pivot: a quarter turn puts it 2 m behind it.
    let cy = 0;
    let cz = 0;
    for (let v = 0; v < asset.vertexCount; v++) {
      cy += asset.frames[o + v * 3 + 1]!;
      cz += asset.frames[o + v * 3 + 2]!;
    }
    expect(cy / asset.vertexCount).toBeCloseTo(1, 3);
    expect(cz / asset.vertexCount).toBeCloseTo(2, 3);
  });

  it('rejects a bone listed before its parent', () => {
    expect(
      () =>
        new Skeleton([
          { name: 'a', parent: 1, pivot: [0, 0, 0] },
          { name: 'b', parent: -1, pivot: [0, 0, 0] },
        ]),
    ).toThrow();
  });
});

describe('Halden Warden', () => {
  const l0 = buildWarden(0);
  const l1 = buildWarden(1);

  it('stays within the triangle and texture budgets', () => {
    expect(tris(l0)).toBeGreaterThanOrEqual(300);
    expect(tris(l0)).toBeLessThanOrEqual(800);
    expect(tris(l1)).toBeGreaterThanOrEqual(60);
    expect(tris(l1)).toBeLessThanOrEqual(150);
    const set = buildWardenSet();
    expect(tris(set.proxy)).toBeLessThanOrEqual(40);
    for (const a of [l0, l1, set.proxy]) {
      // The VAT is vertexCount wide and two rows per frame tall.
      expect(a.vertexCount).toBeLessThanOrEqual(MAX_TEXTURE);
      expect(a.frameCount * 2).toBeLessThanOrEqual(MAX_TEXTURE);
      expect(a.clips.map((c) => c.name)).toEqual(['idle', 'walk', 'attack', 'die']);
      expect(a.clips.length).toBe(CLIP_COUNT);
      for (const clip of a.clips) expect(clip.frames).toBeLessThanOrEqual(16);
    }
  });

  it('keeps the shield contour at L1 (same extent behind the back as L0)', () => {
    const maxZ = (a: UnitAsset): number => Math.max(...a.positions.filter((_, i) => i % 3 === 2));
    const maxY = (a: UnitAsset): number => Math.max(...a.positions.filter((_, i) => i % 3 === 1));
    expect(maxZ(l1)).toBeGreaterThan(0.22);
    expect(maxZ(l0)).toBeGreaterThan(0.22);
    expect(maxY(l1)).toBeGreaterThan(1.75);
    expect(maxY(l0)).toBeGreaterThan(1.75);
    expect(maxY(l0)).toBeLessThan(1.9);
  });

  it('has finite frames, unit normals, valid masks and material classes', () => {
    for (const a of [l0, l1]) {
      expect(a.frames.every(Number.isFinite)).toBe(true);
      expect(a.frameNormals.every(Number.isFinite)).toBe(true);
      expect(Math.max(...a.indices)).toBeLessThan(a.vertexCount);
      for (let v = 0; v < a.vertexCount; v++) {
        expect(a.surf[v * 2]!).toBeGreaterThanOrEqual(0);
        expect(a.surf[v * 2]!).toBeLessThanOrEqual(1);
        expect([0, 1, 2, 3]).toContain(a.surf[v * 2 + 1]);
        const len = Math.hypot(a.normals[v * 3]!, a.normals[v * 3 + 1]!, a.normals[v * 3 + 2]!);
        expect(len).toBeCloseTo(1, 4);
      }
      // Animated normals stay unit length (rigid bones only).
      for (let i = 0; i < a.frameNormals.length; i += 3 * 37) {
        const len = Math.hypot(a.frameNormals[i]!, a.frameNormals[i + 1]!, a.frameNormals[i + 2]!);
        expect(len).toBeCloseTo(1, 4);
      }
    }
  });

  it('is byte-identical across fresh bakes', () => {
    for (const lod of [0, 1] as const) {
      const a = bakeWarden(lod, 'carry');
      const b = bakeWarden(lod, 'carry');
      expect(Buffer.from(a.frames.buffer).equals(Buffer.from(b.frames.buffer))).toBe(true);
      expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
      expect(Buffer.from(a.indices.buffer).equals(Buffer.from(b.indices.buffer))).toBe(true);
    }
  });

  it('plants the soles on the floor in idle and walk and never sinks below it', () => {
    for (const a of [l0, l1]) {
      for (const clip of a.clips) {
        for (let f = 0; f < clip.frames; f++) {
          const o = (clip.start + f) * a.vertexCount * 3;
          let min = Infinity;
          for (let v = 0; v < a.vertexCount; v++) min = Math.min(min, a.frames[o + v * 3 + 1]!);
          expect(min).toBeGreaterThanOrEqual(-1e-4);
          if (clip.name === 'idle' || clip.name === 'walk') {
            // A rigid limb at L1 has no feet, so only L0 can be asserted tight.
            if (a === l0) expect(min).toBeLessThan(0.02);
          }
        }
      }
    }
  });

  it('closes the loops: the pose at phase 1 equals phase 0 for idle, walk and attack', () => {
    for (const stance of ['carry', 'brace'] as const) {
      const motion = wardenMotion(stance);
      for (const clip of [0, 1, 2]) {
        const a = new PoseBuffer(WARDEN_SKELETON.count);
        const b = new PoseBuffer(WARDEN_SKELETON.count);
        motion(clip, 0, a);
        motion(clip, 1, b);
        for (let i = 0; i < a.rot.length; i++) expect(b.rot[i]!).toBeCloseTo(a.rot[i]!, 6);
        for (let i = 0; i < a.pos.length; i++) expect(b.pos[i]!).toBeCloseTo(a.pos[i]!, 6);
      }
    }
  });

  it('carries the shield on the back and braces it in front by changing only the pose', () => {
    const carry = buildWarden(0, 'carry');
    const brace = buildWarden(0, 'brace');
    expect(carry.positions).toEqual(brace.positions); // same rest mesh
    expect(carry.indices).toEqual(brace.indices);
    const maxZ = (a: UnitAsset, frame: number): number => {
      let m = -Infinity;
      for (let v = 0; v < a.vertexCount; v++)
        m = Math.max(m, a.frames[(frame * a.vertexCount + v) * 3 + 2]!);
      return m;
    };
    const minZ = (a: UnitAsset, frame: number): number => {
      let m = Infinity;
      for (let v = 0; v < a.vertexCount; v++)
        m = Math.min(m, a.frames[(frame * a.vertexCount + v) * 3 + 2]!);
      return m;
    };
    // Carried: the shield sticks out behind (+z). Braced: it is in front instead (-z).
    expect(maxZ(carry, 0)).toBeGreaterThan(0.22);
    expect(minZ(brace, 0)).toBeLessThan(minZ(carry, 0) - 0.1);
    expect(maxZ(brace, 0)).toBeLessThan(maxZ(carry, 0) - 0.03);
  });

  it('shows the team on every heading: trim on the sheet look, 30% or more when readable', () => {
    const readable = [buildWarden(0, 'carry', 'readable'), buildWarden(1, 'carry', 'readable')];
    for (const [i, a] of [l0, l1].entries()) {
      for (let h = 0; h < 8; h++) {
        const sheet = teamCoverage(a, (h * Math.PI) / 4);
        expect(sheet.area).toBeGreaterThan(100);
        expect(sheet.mask / sheet.area).toBeGreaterThan(0.005);
        const r = teamCoverage(readable[i]!, (h * Math.PI) / 4);
        expect(r.mask / r.area).toBeGreaterThanOrEqual(0.3);
      }
    }
  });

  it('keeps every refinement revision well formed and reports its size', () => {
    // Revisions above WARDEN_GAME_REVISION are explorations for the product owner (the lab) and
    // exceed the 800-triangle L0 budget; the game uses the latest revision inside it.
    expect(tris(buildWarden(0))).toBeLessThanOrEqual(800);
    expect(WARDEN_GAME_REVISION).toBeLessThanOrEqual(WARDEN_REVISIONS);
    for (let rev = 0; rev <= WARDEN_REVISIONS; rev++) {
      const a = buildWarden(0, 'carry', 'sheet', rev);
      expect(a.frames.every(Number.isFinite)).toBe(true);
      expect(a.vertexCount).toBeLessThanOrEqual(MAX_TEXTURE);
      // Revisions 1 to 4 stay under 1,300; the lofted shaping passes (5+) have no budget yet.
      expect(tris(a)).toBeLessThanOrEqual(rev >= 5 ? 12000 : 1300);
      const b = bakeWarden(0, 'carry', 'sheet', rev);
      expect(Buffer.from(a.frames.buffer).equals(Buffer.from(b.frames.buffer))).toBe(true);
      if (rev <= WARDEN_GAME_REVISION) expect(tris(a)).toBeLessThanOrEqual(800);
    }
  });

  it('bakes both levels of detail quickly (a load-time cost)', () => {
    const t0 = performance.now();
    bakeWarden(0, 'carry');
    bakeWarden(1, 'carry');
    // Desktop measures about 20 to 40 ms; the bound leaves room for a slow CI machine.
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('Warden game mesh with baked detail (revision 9)', () => {
  const tris = (a: UnitAsset): number => a.indices.length / 3;

  it('keeps the L0 triangle budget and carries detail UVs only at L0', () => {
    const l0 = buildWarden(0, 'carry', 'sheet', 9);
    expect(tris(l0)).toBeLessThanOrEqual(800);
    expect(l0.uvs).toBeDefined();
    expect(l0.detail).toBeDefined();
    expect(l0.uvs!.length).toBe(l0.vertexCount * 3);
    // Every layer a vertex names exists in the atlas.
    for (let i = 2; i < l0.uvs!.length; i += 3) {
      expect(l0.uvs![i]!).toBeLessThan(DETAIL_LAYERS);
      expect(Number.isFinite(l0.uvs![i - 2]!) && Number.isFinite(l0.uvs![i - 1]!)).toBe(true);
    }
    const l1 = buildWarden(1, 'carry', 'sheet', 9);
    expect(l1.uvs).toBeUndefined();
    expect(l1.detail).toBeUndefined();
  });

  it('covers most of the surface with detail and still meets the team colour rule', () => {
    const l0 = buildWarden(0, 'carry', 'sheet', 9);
    let mapped = 0;
    for (let i = 2; i < l0.uvs!.length; i += 3) if (l0.uvs![i]! >= 0) mapped++;
    expect(mapped / l0.vertexCount).toBeGreaterThan(0.5);
    const readable = buildWarden(0, 'carry', 'readable', 9);
    for (let h = 0; h < 8; h++) {
      const r = teamCoverage(readable, (h * Math.PI) / 4);
      expect(r.mask / r.area).toBeGreaterThanOrEqual(0.3);
    }
  });

  it('builds a deterministic atlas quickly', () => {
    const t0 = performance.now();
    const a = createDetailAtlas();
    const ms = performance.now() - t0;
    const b = createDetailAtlas();
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
    expect(a.layers).toBe(DETAIL_LAYERS);
    expect(a.data.length).toBe(a.size * a.size * 4 * a.layers);
    // About 30 ms on a desktop; the bound leaves room for a slow CI machine.
    expect(ms).toBeLessThan(600);
  });
});

describe('Warden revision 10 (baked maps on the game mesh)', () => {
  it('keeps the revision 9 shape, unwrapped into one 0 to 1 atlas', () => {
    const v9 = buildWarden(0, 'carry', 'sheet', 9);
    const v10 = buildWarden(0, 'carry', 'sheet', 10);
    expect(v10.indices.length / 3).toBe(v9.indices.length / 3);
    expect(v10.vertexCount).toBeGreaterThanOrEqual(v9.vertexCount);
    expect(v10.vertexCount).toBeLessThanOrEqual(4096);
    expect(v10.uvs).toBeDefined();
    expect(v10.detail).toBeUndefined();
    for (let i = 0; i < v10.uvs!.length; i += 3) {
      expect(v10.uvs![i]!).toBeGreaterThanOrEqual(0);
      expect(v10.uvs![i]!).toBeLessThanOrEqual(1);
      expect(v10.uvs![i + 1]!).toBeGreaterThanOrEqual(0);
      expect(v10.uvs![i + 1]!).toBeLessThanOrEqual(1);
      expect(v10.uvs![i + 2]!).toBeGreaterThanOrEqual(0);
    }
  });

  it('is deterministic', () => {
    const a = bakeWarden(0, 'carry', 'sheet', 10);
    const b = bakeWarden(0, 'carry', 'sheet', 10);
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
    expect(Buffer.from(a.frames.buffer).equals(Buffer.from(b.frames.buffer))).toBe(true);
  });
});
