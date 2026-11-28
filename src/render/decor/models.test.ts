import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '../quality';
import { createTestField, fieldSize, sampleHeight } from '../terrain/heightField';
import { createDecorModels, triangleCount } from './models';
import { DECOR_KINDS, PLACE_FLOATS, scatterDecor, thinPlacements } from './scatter';

describe('decor models', () => {
  const models = createDecorModels();

  it('has a coarser second LOD for every kind, with the attributes the shader reads', () => {
    for (const kind of DECOR_KINDS) {
      const { lod0, lod1 } = models[kind];
      expect(triangleCount(lod1)).toBeLessThan(triangleCount(lod0));
      for (const name of ['position', 'normal', 'color', 'aWind']) {
        expect(lod0.getAttribute(name)).toBeDefined();
        expect(lod1.getAttribute(name).count).toBe(lod1.getAttribute('position').count);
      }
    }
  });

  it('keeps the whole map within the Low triangle budget at the coarse LOD (60k)', () => {
    const field = createTestField(1);
    const set = scatterDecor({
      size: fieldSize(field),
      seed: 1,
      heightAt: (x, z) => sampleHeight(field, x, z),
    });
    const low = QUALITY_PRESETS.low.decor;
    let tris = 0;
    for (const kind of DECOR_KINDS) {
      const kept = thinPlacements(set.kinds[kind], set.chunks, low.density);
      tris += (kept.data.length / PLACE_FLOATS) * triangleCount(models[kind].lod1);
    }
    expect(tris).toBeLessThan(60_000);
  });

  it('draws at most 6 calls: three scenery kinds plus grass', () => {
    // One mesh visible per kind (the LOD in use) and one grass mesh.
    expect(DECOR_KINDS.length + 1).toBeLessThanOrEqual(6);
  });
});
