import { describe, expect, it } from 'vitest';
import { Rig } from './kit';

/** Every triangle's geometric normal and every vertex normal point away from the centre. */
function expectOutward(rig: Rig, centre: readonly [number, number, number]): void {
  const p = (v: number, c: number): number => rig.positions[v * 3 + c]!;
  for (let t = 0; t < rig.indices.length; t += 3) {
    const [i, j, k] = [rig.indices[t]!, rig.indices[t + 1]!, rig.indices[t + 2]!];
    const e1 = [0, 1, 2].map((c) => p(j, c) - p(i, c));
    const e2 = [0, 1, 2].map((c) => p(k, c) - p(i, c));
    const n = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    if (Math.hypot(...n) < 1e-9) continue;
    const out = [0, 1, 2].map((c) => (p(i, c) + p(j, c) + p(k, c)) / 3 - centre[c]!);
    expect(n[0]! * out[0]! + n[1]! * out[1]! + n[2]! * out[2]!).toBeGreaterThan(0);
    for (const v of [i, j, k]) {
      const dot = [0, 1, 2].reduce((a, c) => a + rig.normals[v * 3 + c]! * out[c]!, 0);
      expect(dot).toBeGreaterThan(0);
    }
  }
}

const here = { role: 'torso', at: [0, 1, 0] } as const;
const style = { colour: [0.5, 0.5, 0.5] } as const;

describe('Rig primitives face outwards', () => {
  it('box, including a tapered wedge', () => {
    const plain = new Rig();
    plain.box([1, 2, 0.5], here, style);
    expectOutward(plain, [0, 1, 0]);
    const wedge = new Rig();
    wedge.box([1, 2, 0.5], here, style, { top: 1.3, lean: -0.1 });
    expectOutward(wedge, [0, 1, 0]);
  });

  it('ellipsoid and capsule tube', () => {
    const rig = new Rig();
    rig.ellipsoid([0.5, 0.8, 0.4], 6, 5, here, style);
    expectOutward(rig, [0, 1, 0]);
    const tube = new Rig();
    tube.tube(-1, 1, 0.3, 0.2, 6, here, style, { capBottom: 0.1, capTop: 0.1 });
    expectOutward(tube, [0, 1, 0]);
  });
});
