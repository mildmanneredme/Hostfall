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
  it('is at most 4 draw calls: at most 4 meshes sharing one material', () => {
    const terrain = createTerrain(createTestField(1), createLook(384));
    const meshes = terrain.group.children.filter((c): c is Mesh => c instanceof Mesh);
    expect(meshes.length).toBe(terrain.group.children.length);
    expect(meshes.length).toBeLessThanOrEqual(4);
    expect(new Set(meshes.map((m) => m.material)).size).toBe(1);
    terrain.dispose();
  });

  it('covers the whole map without gaps and with upward-facing triangles', () => {
    const terrain = createTerrain(createTestField(1), createLook(384));
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let area = 0;
    for (const child of terrain.group.children) {
      const geometry = (child as Mesh).geometry;
      const pos = geometry.getAttribute('position');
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
        // Signed area seen from above: positive means counter-clockwise from +y.
        const cross =
          (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)) -
          (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
        expect(cross).toBeGreaterThan(0);
        area += cross / 2;
      }
    }
    expect([minX, maxX, minZ, maxZ]).toEqual([0, 384, 0, 384]);
    expect(area).toBeCloseTo(384 * 384, 3);
    terrain.dispose();
  });

  it('exposes CPU heights matching the field', () => {
    const field = createTestField(1);
    const terrain = createTerrain(field, createLook(384));
    expect(terrain.heightAt(100, 100)).toBe(sampleHeight(field, 100, 100));
    terrain.dispose();
  });
});
