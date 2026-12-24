import { Box3, type Object3D, type Vector3 } from 'three';

/**
 * Motion for rigid-part CAD models that are not humanoids (docs/art/rig-variants.md). The skeleton and its motion travel in
 * the glTF scene extras (`motion`), written from the model's `rig-spec.json` by `tools/cad-import/rig-split.mjs`, so one
 * driver plays every walker, hoverer and tilting machine. Lab only: nothing here runs in a match.
 *
 * Axes are the game frame's (the unit faces -z, +x is its right, +y up). A leg swings about x (forward and back).
 */
type Axis = 'x' | 'y' | 'z';
interface Osc {
  bone: string;
  axis: Axis;
  amp: number;
  hz?: number;
  phase?: number;
  /** Constant offset, radians. */
  off?: number;
}
interface Leg {
  upper: string;
  lower?: string;
  foot?: string;
  /** Gait phase, 0 to 1. */
  phase: number;
  /** Mirror the swing for this leg (rare). */
  sign?: number;
}
export interface WalkerMotion {
  kind: 'walker';
  body: string;
  legs?: Leg[];
  /** Upper-leg swing amplitude, radians. */
  swing?: number;
  /** Extra bend of the lower leg at the top of the step, radians. */
  knee?: number;
  /** Seconds per gait cycle. */
  period?: number;
  /** Body bob, metres, twice per cycle. */
  bob?: number;
  /** Hover bob of the body in every clip but the fall, metres. */
  hover?: number;
  /** Body pitch while walking, radians. */
  pitch?: number;
  idle?: Osc[];
  walk?: Osc[];
  /** One-shot: oscillations scaled by sin(pi * p), and a lunge of the body in metres along -z. */
  attack?: { bones: Osc[]; lunge?: number };
  /** Settles to these angles and sinks. */
  die?: { bones: Osc[]; sink?: number; pitch?: number; roll?: number };
}
export interface VariantRigDriver {
  update(clip: number, seconds: number): void;
}

const AXES: Axis[] = ['x', 'y', 'z'];

export function attachVariantRig(model: Object3D): VariantRigDriver | null {
  const motion = model.userData['motion'] as WalkerMotion | undefined;
  if (!motion || motion.kind !== 'walker') return null;
  const find = (n: string): Object3D | null => model.getObjectByName(n) ?? null;
  const body = find(motion.body);
  if (!body) return null;
  const rest = new Map<Object3D, Vector3>();
  const restRot = new Map<Object3D, [number, number, number]>();
  const track = (n: string): Object3D | null => {
    const o = find(n);
    if (o && !rest.has(o)) {
      rest.set(o, o.position.clone());
      restRot.set(o, [o.rotation.x, o.rotation.y, o.rotation.z]);
    }
    return o;
  };
  const legs = (motion.legs ?? []).map((l) => ({
    ...l,
    u: track(l.upper),
    l: l.lower ? track(l.lower) : null,
    f: l.foot ? track(l.foot) : null,
  }));
  track(motion.body);
  const all = new Set<string>([motion.body]);
  for (const l of motion.legs ?? []) for (const n of [l.upper, l.lower, l.foot]) if (n) all.add(n);
  const oscs = [
    ...(motion.idle ?? []),
    ...(motion.walk ?? []),
    ...(motion.attack?.bones ?? []),
    ...(motion.die?.bones ?? []),
  ];
  for (const o of oscs) {
    track(o.bone);
    all.add(o.bone);
  }
  const bodyRest = rest.get(body)!.clone();
  const baseY = model.position.y;
  const box = new Box3();
  const rot = (o: Object3D, a: Axis, v: number): void => {
    o.rotation[a] += v;
  };
  const applyOsc = (list: Osc[], t: number, gain: number): void => {
    for (const o of list) {
      const b = find(o.bone);
      if (!b) continue;
      rot(
        b,
        o.axis,
        (o.off ?? 0) * gain +
          o.amp * gain * Math.sin(2 * Math.PI * ((o.hz ?? 1) * t + (o.phase ?? 0))),
      );
    }
  };
  return {
    update(clip, seconds) {
      // reset every driven bone to its rest pose
      for (const [o, p] of rest) {
        o.position.copy(p);
        const r = restRot.get(o)!;
        o.rotation.set(r[0], r[1], r[2]);
      }
      body.position.copy(bodyRest);
      model.position.y = baseY;
      if (clip !== 3 && motion.hover)
        body.position.y += motion.hover * Math.sin(2 * Math.PI * 0.8 * seconds);
      const period = motion.period ?? 1;
      const cyc = seconds / period;
      if (clip === 0) {
        applyOsc(motion.idle ?? [], seconds, 1);
      } else if (clip === 1) {
        applyOsc(motion.walk ?? motion.idle ?? [], seconds, 1);
        const swing = motion.swing ?? 0.5;
        const knee = motion.knee ?? 0.6;
        for (const leg of legs) {
          const ph = cyc + leg.phase;
          const s = Math.sin(2 * Math.PI * ph) * (leg.sign ?? 1);
          const lift = Math.max(0, Math.cos(2 * Math.PI * ph)); // 1 mid-swing (foot forward and up)
          if (leg.u) rot(leg.u, 'x', swing * s);
          if (leg.l) rot(leg.l, 'x', knee * lift);
          if (leg.f) rot(leg.f, 'x', -swing * s - knee * lift * 0.6);
        }
        body.position.y += (motion.bob ?? 0.02) * Math.abs(Math.sin(2 * Math.PI * cyc));
        body.rotation.x += (motion.pitch ?? 0) * Math.sin(4 * Math.PI * cyc);
      } else if (clip === 2) {
        const p = (seconds % 2.2) / 1.1;
        const k = p < 1 ? Math.sin(Math.PI * p) : 0;
        applyOsc(motion.idle ?? [], seconds, 0.4);
        for (const o of motion.attack?.bones ?? []) {
          const b = find(o.bone);
          if (b) rot(b, o.axis, (o.off ?? 0) * k + o.amp * k);
        }
        body.position.z -= (motion.attack?.lunge ?? 0) * k;
      } else {
        const p = Math.min(1, (seconds % 3.4) / 1.4);
        const e = 1 - (1 - p) * (1 - p);
        const d = motion.die;
        for (const o of d?.bones ?? []) {
          const b = find(o.bone);
          if (b) rot(b, o.axis, (o.off ?? 0) * e + o.amp * e);
        }
        body.position.y -= (d?.sink ?? 0.2) * e;
        body.rotation.x += (d?.pitch ?? 0) * e;
        body.rotation.z += (d?.roll ?? 0) * e;
      }
      model.updateMatrixWorld(true);
      if (clip <= 1) {
        // keep the lowest sole on the floor (the walk's bob lifts, never sinks)
        box.makeEmpty();
        for (const leg of legs) box.expandByObject(leg.f ?? leg.l ?? leg.u!, true);
        if (box.min.y < 0) model.position.y = baseY - box.min.y;
      }
      void AXES;
    },
  };
}
