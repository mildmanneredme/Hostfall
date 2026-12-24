import { Box3, Euler, Quaternion, type Object3D, Vector3 } from 'three';
import { CLIPS } from '../render/units/placeholder';

/**
 * Plays procedural motions on a rigid-part creature glTF made by `tools/cad-import/rig-build.mjs` (rig family
 * `creature-v1`, see `docs/art/rigged-creatures.md`). Each bone node carries a `motion` descriptor in its glTF extras, so one
 * driver animates hexapods, quadrupeds and walkers alike. Lab only: nothing here runs in a match.
 *
 * Frame: the model faces -z, +x is its right. A leg that points out along +x swings forward with +yaw (rotation about y) and
 * lifts with +roll (about z); the left side mirrors both, which `side` handles.
 */
export type CreatureMotion =
  | {
      kind: 'body';
      bob?: number;
      roll?: number;
      yaw?: number;
      rear?: number;
      lunge?: number;
      /** Die clip: roll in radians (default 0.3) and drop in metres (default 0.2); a mount falls onto its side. */
      fall?: number;
      sink?: number;
      /** Constant lift in metres (floating creatures); in the die clip it falls to the ground. */
      hover?: number;
    }
  | {
      /** A reaching limb (feeler arm, claw): sways idle, counter-swings in the walk, strikes in the attack, curls in the die. */
      kind: 'arm';
      side: 1 | -1;
      seg: 0 | 1;
      strike?: number;
    }
  | { kind: 'pulse'; amp: number }
  | {
      kind: 'leg';
      side: 1 | -1;
      /** Gait phase 0..1 within the cycle (tripod: alternate legs 0 and 0.5). */
      phase: number;
      /** 0 upper, 1 lower (knee) segment; 2 a foot of a `hang` leg, which counter-rotates so the sole stays level. */
      seg: 0 | 1 | 2;
      /** The front pair strikes in the attack clip. */
      front?: boolean;
      /** Radians. */
      swing?: number;
      lift?: number;
      knee?: number;
      /** The lowest point of these bones is planted on the floor. */
      foot?: boolean;
      /** The leg hangs straight down (a horse's) rather than reaching out along x: swing and lift pitch about x. */
      hang?: boolean;
    }
  | { kind: 'sway'; amp: number; lag?: number; axis?: 'x' | 'y' | 'z'; droop?: number }
  | { kind: 'static' };

export interface CreatureRigDriver {
  /** Poses the model for `clip` (0 idle, 1 walk, 2 attack, 3 die) `seconds` after the clip started. */
  update(clip: number, seconds: number): void;
}

const TAU = Math.PI * 2;
const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 0 before `a`, up to 1 at `b`, back to 0 at `c`. */
const bump = (a: number, b: number, c: number, x: number): number =>
  sstep(a, b, x) * (1 - sstep(b, c, x));
const fract = (x: number): number => x - Math.floor(x);

export function attachCreatureRig(model: Object3D): CreatureRigDriver | null {
  const nodes: { node: Object3D; m: CreatureMotion; rest: Vector3 }[] = [];
  model.traverse((o) => {
    const m = o.userData['motion'] as CreatureMotion | undefined;
    if (m) nodes.push({ node: o, m, rest: o.position.clone() });
  });
  if (!nodes.length) return null;
  const feet = nodes.filter((n) => n.m.kind === 'leg' && n.m.foot).map((n) => n.node);
  const box = new Box3();
  const baseY = model.position.y;
  const qa = new Quaternion();
  const eul = new Euler();
  const axisOf = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;

  /** yaw about y, roll about z, pitch about x, composed in the skeleton's order. */
  const setRot = (o: Object3D, yaw: number, roll: number, pitch: number): void => {
    eul.set(pitch, yaw, roll, 'YZX');
    o.quaternion.setFromEuler(eul);
  };

  return {
    update(clip, seconds) {
      const info = CLIPS[clip] ?? CLIPS[0]!;
      const frames = info.loop ? info.frames : info.frames - 1;
      const raw = (seconds * info.fps) / frames;
      // The one-shot holds its last frame for a while, then restarts so it can be watched again.
      const p = info.loop ? raw % 1 : Math.min(1, raw % 2.5);
      for (const { node, m, rest } of nodes) {
        let yaw = 0,
          roll = 0,
          pitch = 0;
        const dx = 0;
        let dy = 0,
          dz = 0;
        if (m.kind === 'body') {
          dy = m.hover ?? 0;
          if (clip === 0) {
            dy += (m.bob ?? 0.02) * 0.5 * Math.sin(p * TAU);
            pitch = 0.01 * Math.sin(p * TAU + 1);
          } else if (clip === 1) {
            dy += (m.bob ?? 0.02) * Math.cos(p * TAU * 2);
            roll = (m.roll ?? 0.03) * Math.sin(p * TAU);
            yaw = (m.yaw ?? 0.02) * Math.cos(p * TAU);
          } else if (clip === 2) {
            // wind up (rear up), strike forward and down, recover
            const up = bump(0, 0.25, 0.5, p);
            const hit = bump(0.25, 0.45, 0.75, p);
            pitch = (m.rear ?? 0.25) * up - 0.12 * hit;
            dz = -(m.lunge ?? 0.3) * hit;
            dy += 0.05 * up;
          } else {
            const e = 1 - Math.pow(1 - p, 3);
            roll = (m.fall ?? 0.3) * e;
            dy = -(m.sink ?? 0.2) * e - (m.hover ?? 0) * e;
            pitch = -0.08 * e;
          }
        } else if (m.kind === 'leg') {
          const side = m.side;
          const swing = m.swing ?? 0.3;
          const lift = m.lift ?? 0.55;
          const knee = m.knee ?? 0.9;
          let fwd = 0,
            lf = 0,
            curl = 0;
          if (clip === 0) {
            fwd = 0.03 * Math.sin(p * TAU + m.phase * 3);
          } else if (clip === 1) {
            const f = fract(p + m.phase);
            fwd = swing * Math.cos(f * TAU);
            lf = Math.max(0, -Math.sin(f * TAU));
          } else if (clip === 2) {
            if (m.front) {
              const up = bump(0, 0.25, 0.5, p);
              const hit = bump(0.25, 0.4, 0.7, p);
              fwd = 0.5 * hit - 0.15 * up;
              lf = 0.9 * up * (1 - hit);
            } else {
              // the rest brace against the lunge
              fwd = -0.15 * bump(0.2, 0.4, 0.8, p);
            }
          } else {
            curl = 1 - Math.pow(1 - p, 3);
          }
          if (m.hang) {
            // Hanging leg: positive pitch about x swings the foot forward (the model faces -z); the knee folds backward.
            const upper = fwd + lift * lf - curl * 0.3;
            const lower = -knee * lf + curl * 0.6;
            pitch = m.seg === 0 ? upper : m.seg === 1 ? lower : -(upper + lower);
          } else {
            yaw = side * (fwd + curl * 0.35);
            if (m.seg === 2) roll = 0;
            else if (m.seg === 0) roll = side * (lift * lf + curl * 1.0);
            else roll = -side * (knee * lf + curl * 1.35);
          }
        } else if (m.kind === 'arm') {
          const side = m.side;
          const k = m.strike ?? 0.9;
          let fwd = 0,
            up = 0,
            curl = 0;
          if (clip === 0) fwd = 0.06 * Math.sin(p * TAU + (side > 0 ? 0 : 1.5));
          else if (clip === 1) fwd = 0.2 * Math.sin(p * TAU + (side > 0 ? 0 : Math.PI));
          else if (clip === 2) {
            const wind = bump(0, 0.25, 0.5, p);
            const hit = bump(0.25, 0.4, 0.7, p);
            fwd = k * hit - 0.3 * wind;
            up = 0.6 * wind;
          } else curl = 1 - Math.pow(1 - p, 3);
          yaw = side * (fwd + curl * 0.3);
          roll =
            m.seg === 0
              ? side * (up + curl * 0.8)
              : -side * (0.5 * up + curl * 1.2 + (clip === 2 ? 0.4 * bump(0.25, 0.4, 0.7, p) : 0));
        } else if (m.kind === 'pulse') {
          let sc = 0;
          if (clip <= 1) sc = m.amp * 0.5 * Math.sin(p * TAU * (clip + 1));
          else if (clip === 2) sc = m.amp * 2 * bump(0, 0.3, 0.6, p);
          else sc = -m.amp * 3 * (1 - Math.pow(1 - p, 3));
          node.scale.setScalar(1 + sc);
          node.position.copy(rest);
          continue;
        } else if (m.kind === 'sway') {
          const lag = m.lag ?? 0;
          const a = m.amp;
          const ax = axisOf[m.axis ?? 'x'];
          let s = 0;
          if (clip === 0) s = 0.4 * a * Math.sin(p * TAU - lag * 6);
          else if (clip === 1) s = a * Math.sin(p * TAU * 2 - lag * 6);
          else if (clip === 2) s = a * 1.5 * Math.sin(p * TAU * 2 - lag * 6);
          else s = (m.droop ?? 0.6) * (1 - Math.pow(1 - p, 3));
          qa.setFromAxisAngle(axisVec(ax), s);
          node.quaternion.copy(qa);
          node.position.copy(rest);
          continue;
        }
        setRot(node, yaw, roll, pitch);
        node.position.set(rest.x + dx, rest.y + dy, rest.z + dz);
      }
      model.position.y = baseY;
      model.updateMatrixWorld(true);
      // Idle and walk plant the lowest foot; the one-shot die settles the body onto the floor; attack only lifts out of it.
      if (clip <= 1 && feet.length) {
        box.makeEmpty();
        for (const f of feet) box.expandByObject(f, true);
        model.position.y = baseY - box.min.y;
      } else if (clip === 3) {
        box.setFromObject(model, true);
        model.position.y = baseY - box.min.y;
      } else {
        box.setFromObject(model, true);
        if (box.min.y < 0) model.position.y = baseY - box.min.y;
      }
    },
  };
}

const axisScratch = new Vector3();
function axisVec(a: readonly [number, number, number]): Vector3 {
  return axisScratch.set(a[0], a[1], a[2]);
}
