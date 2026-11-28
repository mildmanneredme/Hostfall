import { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { createTestField, fieldSize, sampleHeight } from './heightField';
import { createLook } from '../look/look';
import { createTerrain } from './terrain';

describe('test height field', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = createTestField(1);
    const b = createTestField(1);
    const c = createTestField(2);
    expect(Array.from(a.heights)).toEqual(Array.from(b.heights));
    expect(Array.from(a.heights)).not.toEqual(Array.from(c.heights));
  });

  it('is a 384 m map with sensible, non-negative heights', () => {
    const f = createTestField(1);
    expect(fieldSize(f)).toBe(384);
    let min = Infinity;
    let max = -Infinity;
    for (const h of f.heights) {
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
    expect(min).toBeGreaterThanOrEqual(0);
    expect(max).toBeGreaterThan(15);
    expect(max).toBeLessThan(45);
  });

  it('samples bilinearly and clamps outside the map', () => {
    const f = {
      samples: 3,
      cellSize: 10,
      heights: new Float32Array([0, 10, 20, 0, 10, 20, 0, 10, 20]),
    };
    expect(sampleHeight(f, 0, 0)).toBe(0);
    expect(sampleHeight(f, 5, 0)).toBeCloseTo(5, 6);
    expect(sampleHeight(f, 15, 7)).toBeCloseTo(15, 6);
    expect(sampleHeight(f, 1e6, -1e6)).toBe(20);
  });
});

describe('terrain', () => {
  const chunksOf = (terrain: ReturnType<typeof createTerrain>) =>
    terrain.group.children.filter(
      (c): c is Mesh => c instanceof Mesh && c.name === 'terrain-chunk',
    );

  it('is at most 4 chunk draw calls sharing one material, plus one for the cloud sea', () => {
    const terrain = createTerrain(createTestField(1), createLook(384));
    const chunks = chunksOf(terrain);
    expect(chunks.length).toBeLessThanOrEqual(4);
    expect(new Set(chunks.map((m) => m.material)).size).toBe(1);
    // Walls live inside the chunk geometry; the only other child on a dry map is the sea.
    expect(terrain.group.children.map((c) => c.name).sort()).toEqual([
      'cloud-sea',
      'terrain-chunk',
      'terrain-chunk',
      'terrain-chunk',
      'terrain-chunk',
    ]);
    terrain.dispose();
  });

  it('adds water as one more draw call only when a level is given', () => {
    const terrain = createTerrain(createTestField(1), createLook(384), undefined, {
      waterLevel: 3,
    });
    expect(terrain.group.children.filter((c) => c.name === 'water').length).toBe(1);
    expect(terrain.group.children.length).toBe(6);
    terrain.dispose();
  });

  it('covers the whole map without gaps, ground facing up and border walls facing out', () => {
    const terrain = createTerrain(createTestField(1), createLook(384));
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let area = 0;
    let wallTriangles = 0;
    for (const child of chunksOf(terrain)) {
      const geometry = child.geometry;
      const pos = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      const index = geometry.getIndex();
      if (!index) throw new Error('indexed geometry expected');
      for (let i = 0; i < pos.count; i++) {
        minX = Math.min(minX, pos.getX(i));
        maxX = Math.max(maxX, pos.getX(i));
        minZ = Math.min(minZ, pos.getZ(i));
        maxZ = Math.max(maxZ, pos.getZ(i));
      }
      for (let t = 0; t < index.count; t += 3) {
        const a = index.getX(t);
        const b = index.getX(t + 1);
        const c = index.getX(t + 2);
        if (
          pos.getY(a) === 0 &&
          pos.getY(b) === 0 &&
          pos.getY(c) === 0 &&
          normal.getX(a) === 0 &&
          normal.getZ(a) === 0
        ) {
          // Ground: signed area seen from above is positive for counter-clockwise from +y.
          const cross =
            (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)) -
            (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
          expect(cross).toBeGreaterThan(0);
          area += cross / 2;
        } else {
          // Wall: position.y is the drop (0 ground, 1 foot), so world y is minus that. The
          // counter-clockwise face normal must agree with the outward vertex normal.
          const u = [
            pos.getX(b) - pos.getX(a),
            -(pos.getY(b) - pos.getY(a)),
            pos.getZ(b) - pos.getZ(a),
          ] as const;
          const v = [
            pos.getX(c) - pos.getX(a),
            -(pos.getY(c) - pos.getY(a)),
            pos.getZ(c) - pos.getZ(a),
          ] as const;
          const face = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
          ] as const;
          expect(face[0] * normal.getX(a) + face[2] * normal.getZ(a)).toBeGreaterThan(0);
          wallTriangles++;
        }
      }
    }
    expect([minX, maxX, minZ, maxZ]).toEqual([0, 384, 0, 384]);
    expect(area).toBeCloseTo(384 * 384, 3);
    // Four sides, each 384 m of wall at 4 m per quad, two triangles a quad.
    expect(wallTriangles).toBe(4 * (384 / 4) * 2);
    terrain.dispose();
  });

  it('exposes CPU heights matching the field', () => {
    const field = createTestField(1);
    const terrain = createTerrain(field, createLook(384));
    expect(terrain.heightAt(100, 100)).toBe(sampleHeight(field, 100, 100));
    terrain.dispose();
  });
});
