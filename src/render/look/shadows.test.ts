import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fitSunCamera, type GroundView } from './shadows';

const SIZE = 2048;
const MAP = 384;
const sun = new Vector3(-0.62, 0.58, 0.42).normalize();

/** Position of a world point in shadow-map texels, after fitting to `view`. */
function texelOf(point: Vector3, view: GroundView): { x: number; y: number; texel: number } {
  const camera = new OrthographicCamera();
  const { texel } = fitSunCamera(camera, sun, MAP, view, SIZE);
  const clip = point
    .clone()
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4(camera.projectionMatrix);
  return { x: (clip.x * 0.5 + 0.5) * SIZE, y: (clip.y * 0.5 + 0.5) * SIZE, texel };
}

const frac = (v: number) => v - Math.floor(v);

describe('fitSunCamera', () => {
  const width = 80;
  const depth = 60;
  const view = (x: number, z: number): GroundView => ({
    minX: x - width / 2,
    maxX: x + width / 2,
    minZ: z - depth / 2,
    maxZ: z + depth / 2,
  });

  it('keeps a fixed world point at the same place inside its texel while the view pans', () => {
    const point = new Vector3(200.3, 3.1, 150.7);
    // Pan in steps of a few centimetres, far below one texel (view width / 2048 is about 4 cm).
    const fracs: { x: number; y: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const t = texelOf(point, view(190 + i * 0.013, 150 + i * 0.007));
      fracs.push({ x: frac(t.x), y: frac(t.y) });
    }
    for (const f of fracs) {
      expect(Math.abs(f.x - fracs[0]!.x)).toBeLessThan(1e-3);
      expect(Math.abs(f.y - fracs[0]!.y)).toBeLessThan(1e-3);
    }
  });

  it('contains the whole view box inside the shadow window', () => {
    const camera = new OrthographicCamera();
    const v = view(150, 200);
    fitSunCamera(camera, sun, MAP, v, SIZE);
    for (const x of [v.minX, v.maxX]) {
      for (const z of [v.minZ, v.maxZ]) {
        for (const y of [-2, 34]) {
          const c = new Vector3(x, y, z)
            .applyMatrix4(camera.matrixWorldInverse)
            .applyMatrix4(camera.projectionMatrix);
          expect(Math.abs(c.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(c.y)).toBeLessThanOrEqual(1);
          expect(Math.abs(c.z)).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
