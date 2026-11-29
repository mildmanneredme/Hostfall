import { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import type { Look } from '../look/look';
import { STRUCTURE_MESHES, structureModel } from './models';
import { createStructureRenderer, type StructureSource } from './structureRenderer';

const stubLook = { uniforms: {}, bind() {} } as unknown as Look;

function renderer() {
  return createStructureRenderer({
    look: stubLook,
    heightTexture: new DataTexture(new Float32Array(4), 2, 2),
    samples: 2,
    cellSize: 100,
    capacity: 8,
  });
}

interface Row {
  x: number;
  z: number;
  kind: number;
  owner: number;
  flags: number;
  hp: number;
  build: number;
}
const source = (rows: Row[]): StructureSource => ({
  structureCount: rows.length,
  structX: (i) => rows[i]!.x,
  structZ: (i) => rows[i]!.z,
  structKind: (i) => rows[i]!.kind,
  structOwner: (i) => rows[i]!.owner,
  structFlags: (i) => rows[i]!.flags,
  structHp: (i) => rows[i]!.hp,
  structBuild: (i) => rows[i]!.build,
});
const row = (kind: number, x = 10): Row => ({
  x,
  z: 20,
  kind,
  owner: 1,
  flags: 5,
  hp: 50,
  build: 100,
});

describe('structure models', () => {
  it.each([...STRUCTURE_MESHES, 'unlisted-mesh'])('%s is a sound triangle soup', (name) => {
    const g = structureModel(name);
    const pos = g.getAttribute('position');
    expect(pos.count).toBeGreaterThan(30);
    expect(pos.count % 3).toBe(0);
    for (const attr of ['normal', 'color', 'aPart', 'aHeight']) {
      expect(g.getAttribute(attr).count).toBe(pos.count);
    }
    const heights = g.getAttribute('aHeight');
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
      expect(heights.getX(i)).toBeGreaterThanOrEqual(0);
      expect(heights.getX(i)).toBeLessThanOrEqual(1);
    }
  });
});

describe('structure renderer', () => {
  it('draws one call per distinct model and fills the instance buffers from the snapshot', () => {
    const r = renderer();
    r.setKinds([
      { mesh: 'bastion', radius: 6 },
      { mesh: 'depot', radius: 3 },
      { mesh: 'depot', radius: 2 },
    ]);
    r.apply(source([row(0), row(1, 30), row(2, 40)]));
    expect(r.count).toBe(3);
    expect(r.drawCalls()).toBe(2);
    const depot = r.group.children[1] as unknown as {
      geometry: { instanceCount: number; getAttribute(n: string): { array: Float32Array } };
    };
    expect(depot.geometry.instanceCount).toBe(2);
    const place = depot.geometry.getAttribute('aPlace').array;
    expect([place[0], place[1], place[2]]).toEqual([30, 20, 3]);
    expect(place[6]).toBe(2); // the second depot kind keeps its own footprint
    const state = depot.geometry.getAttribute('aState').array;
    expect([state[0], state[1], state[2], state[3]]).toEqual([1, 1, 0.5, 5]);
    r.dispose();
  });

  it('skips unknown kinds, honours the capacity, and clears on an empty snapshot', () => {
    const r = renderer();
    r.setKinds([{ mesh: 'bastion', radius: 6 }]);
    r.apply(source([row(0), row(7), ...Array.from({ length: 20 }, () => row(0))]));
    expect(r.count).toBe(7); // the first 8 records, one of them an unknown kind
    r.apply(source([]));
    expect(r.count).toBe(0);
    expect(r.drawCalls()).toBe(0);
    r.dispose();
  });
});
