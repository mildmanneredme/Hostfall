import { describe, expect, it } from 'vitest';
import { createImpostorMaterial } from '../units/impostor';
import { createTerrainMaterial } from '../materials/terrainMaterial';
import { createUnitMaterial } from '../materials/unitMaterial';
import { createTestField } from '../terrain/heightField';
import { createTerrain } from '../terrain/terrain';
import { Vector3, DataTexture } from 'three';
import { createLook, displayColour } from './look';
import { GOLDEN_AFTERNOON, LIGHT_PRESETS } from './presets';

const MAP = 384;
const LIGHT_UNIFORMS = ['uSun', 'uSunCol', 'uHaze', 'uHazeParams', 'uLookParams', 'uEnv'] as const;

describe('light preset data', () => {
  it('has a unit-length sun direction above the horizon and sane colours', () => {
    const p = GOLDEN_AFTERNOON;
    expect(Math.hypot(...p.sunDirection)).toBeCloseTo(1, 6);
    expect(p.sunDirection[1]).toBeGreaterThan(0.3);
    // The sun is warm: more red than blue.
    expect(p.sunColour[0]).toBeGreaterThan(p.sunColour[2]);
    // Sky is cool: more blue than red.
    expect(p.skyZenith[2]).toBeGreaterThan(p.skyZenith[0]);
    expect(Object.values(LIGHT_PRESETS)).toContain(p);
  });
});

describe('look', () => {
  it('turns the preset into shared uniforms', () => {
    const look = createLook(MAP);
    expect(look.uniforms.uSunCol.value.toArray()).toEqual([...GOLDEN_AFTERNOON.sunColour]);
    expect(look.uniforms.uHazeParams.value.z).toBe(MAP);
    look.setTime(12.5);
    expect(look.uniforms.uHazeParams.value.w).toBe(12.5);
  });

  it('matches the background to tone-mapped haze: lighter than black, darker than white', () => {
    const c = displayColour(GOLDEN_AFTERNOON.hazeColour, GOLDEN_AFTERNOON.exposure);
    expect(c.r).toBeGreaterThan(0.2);
    expect(c.r).toBeLessThan(1);
    expect(displayColour([0, 0, 0], 1).r).toBe(0);
  });
});

describe('materials read their light from the preset', () => {
  const look = createLook(MAP);
  const texture = new DataTexture(new Uint16Array(4), 2, 2);
  const common = { look, heightTexture: texture, samples: 2, cellSize: 1 };

  function expectShared(uniforms: Record<string, { value: unknown }>): void {
    for (const name of LIGHT_UNIFORMS) {
      // The very same uniform object, so a preset change reaches every material at once.
      expect(uniforms[name]).toBe(look.uniforms[name]);
    }
  }

  it('terrain', () => {
    expectShared(createTerrainMaterial(common).uniforms);
    expectShared(
      (
        createTerrain(createTestField(1), look).group.children[0] as unknown as {
          material: { uniforms: Record<string, { value: unknown }> };
        }
      ).material.uniforms,
    );
  });

  it('units and impostors', () => {
    expectShared(
      createUnitMaterial({
        ...common,
        baseColour: new Vector3(0.3, 0.3, 0.3),
        vat: texture,
        clips: new Float32Array(16),
      }).uniforms,
    );
    expectShared(
      createImpostorMaterial({ ...common, atlas: texture, clips: new Float32Array(16) }).uniforms,
    );
  });
});

describe('Low path', () => {
  it('toggles one shared define on every bound lit material', () => {
    const look = createLook(MAP);
    const texture = new DataTexture(new Uint16Array(4), 2, 2);
    const terrain = createTerrainMaterial({
      look,
      heightTexture: texture,
      samples: 2,
      cellSize: 1,
    });
    const unit = createUnitMaterial({
      look,
      heightTexture: texture,
      samples: 2,
      cellSize: 1,
      baseColour: new Vector3(0.3, 0.3, 0.3),
      vat: texture,
      clips: new Float32Array(16),
    });
    expect(terrain.defines).toBe(unit.defines);
    expect(terrain.defines?.['LOOK_LOW']).toBeUndefined();
    const before = terrain.version;
    look.setLowPath(true);
    expect(look.lowPath).toBe(true);
    expect(terrain.defines?.['LOOK_LOW']).toBe('');
    expect(terrain.version).toBeGreaterThan(before);
    look.setLowPath(false);
    expect(unit.defines?.['LOOK_LOW']).toBeUndefined();
  });
});
