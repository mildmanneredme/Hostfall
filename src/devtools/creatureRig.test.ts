import { Group, Mesh, BoxGeometry, Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { attachCreatureRig, type CreatureMotion } from './creatureRig';

/** A body with one two-segment leg on each side, built the way rig-build.mjs lays nodes out. */
function makeCreature(): Group {
  const model = new Group();
  const bone = (
    name: string,
    parent: Group,
    x: number,
    y: number,
    z: number,
    motion: CreatureMotion,
  ): Group => {
    const g = new Group();
    g.name = name;
    g.position.set(x, y, z);
    g.userData['motion'] = motion;
    parent.add(g);
    return g;
  };
  const body = bone('body', model, 0, 1, 0, { kind: 'body', bob: 0.03 });
  body.add(new Mesh(new BoxGeometry(1, 0.3, 1.5)));
  for (const side of [-1, 1] as const) {
    const up = bone(`up${side}`, body, side * 0.5, 0, 0, {
      kind: 'leg',
      side,
      phase: side > 0 ? 0 : 0.5,
      seg: 0,
    });
    up.add(new Mesh(new BoxGeometry(0.1, 0.1, 0.1)));
    const lo = bone(`lo${side}`, up, side * 0.5, 0.2, 0, {
      kind: 'leg',
      side,
      phase: side > 0 ? 0 : 0.5,
      seg: 1,
      foot: true,
    });
    const tip = new Mesh(new BoxGeometry(0.1, 0.8, 0.1));
    tip.position.set(side * 0.1, -0.6, 0);
    lo.add(tip);
  }
  const root = new Group();
  root.add(model);
  return root;
}

describe('creature rig driver', () => {
  it('finds nothing to drive on a plain model', () => {
    expect(attachCreatureRig(new Group())).toBeNull();
  });

  it('keeps every clip finite and the feet on the floor in idle and walk', () => {
    const model = makeCreature();
    const rig = attachCreatureRig(model);
    expect(rig).not.toBeNull();
    for (let clip = 0; clip < 4; clip++) {
      for (let t = 0; t < 4; t += 0.17) {
        rig!.update(clip, t);
        const box = new Box3().setFromObject(model, true);
        expect(Number.isFinite(box.min.y) && Number.isFinite(box.max.y)).toBe(true);
        if (clip === 0 || clip === 1) {
          const feet = new Box3();
          model.traverse((o) => {
            if (
              (o.userData['motion'] as CreatureMotion | undefined)?.kind === 'leg' &&
              (o.userData['motion'] as { foot?: boolean }).foot
            )
              feet.expandByObject(o, true);
          });
          expect(Math.abs(feet.min.y)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('walks the two legs half a cycle apart', () => {
    const model = makeCreature();
    const rig = attachCreatureRig(model)!;
    rig.update(1, 0.2);
    model.updateMatrixWorld(true);
    const footZ = (name: string): number =>
      new Box3().setFromObject(model.getObjectByName(name)!, true).getCenter(new Vector3()).z;
    // one foot is forward of the other (the mirrored legs swing opposite ways in world space)
    expect(Math.abs(footZ('lo1') - footZ('lo-1'))).toBeGreaterThan(0.02);
  });
});
