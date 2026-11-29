import { MATERIAL_METAL, type Placement, type Rgb, Rig, type Style } from '../kit';
import type { UnitAssetSet } from '../unitRenderer';
import type { UnitAsset } from '../vat';
import { buildRigRev, WARDEN_GAME_REVISION } from './wardenRev';
import { createDetailAtlas } from '../detail';
import { buildRigLow } from './wardenLow';
import { buildRigOrganic } from './wardenOrganic';
import { unwrapRig, type WardenUnwrap } from './wardenBaked';
import { bakeSkeleton, type Motion, type PoseBuffer, Skeleton } from './skeleton';

/**
 * Halden Compact Warden, built procedurally to the reference sheet
 * `docs/art/faction-turnarounds/halden-wardens.png`: quilted cream coat, oxblood tabard and
 * yoke with brass sun roundels, steel helmet with a brim, vambraces and greaves, a belt
 * pouch, and the rear sun shield carried on one socket bone (back-carry and brace are the
 * same bone with different poses). Oxblood is dressing, not the team mask: the owner's colour
 * goes on the helmet band, upper-arm bands, tabard hem and the shield's field.
 *
 * Pure function of the stance and level of detail: no randomness, same bytes every run.
 */

export type WardenBone =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'head'
  | 'shield'
  | 'uArmL'
  | 'fArmL'
  | 'uArmR'
  | 'fArmR'
  | 'thighL'
  | 'shinL'
  | 'footL'
  | 'thighR'
  | 'shinR'
  | 'footR';

export const WARDEN_SKELETON = new Skeleton<WardenBone>([
  { name: 'hips', parent: -1, pivot: [0, 0.95, 0] },
  { name: 'spine', parent: 0, pivot: [0, 1.0, 0] },
  { name: 'chest', parent: 1, pivot: [0, 1.28, 0] },
  { name: 'head', parent: 2, pivot: [0, 1.55, 0] },
  // The shield's socket: a hinge at the left shoulder. Carried on the back at rest.
  { name: 'shield', parent: 2, pivot: [-0.3, 1.45, 0] },
  { name: 'uArmL', parent: 2, pivot: [-0.27, 1.46, 0] },
  { name: 'fArmL', parent: 5, pivot: [-0.3, 1.14, 0] },
  { name: 'uArmR', parent: 2, pivot: [0.27, 1.46, 0] },
  { name: 'fArmR', parent: 7, pivot: [0.3, 1.14, 0] },
  { name: 'thighL', parent: 0, pivot: [-0.11, 0.93, 0] },
  { name: 'shinL', parent: 9, pivot: [-0.11, 0.5, 0] },
  { name: 'footL', parent: 10, pivot: [-0.11, 0.09, 0] },
  { name: 'thighR', parent: 0, pivot: [0.11, 0.93, 0] },
  { name: 'shinR', parent: 12, pivot: [0.11, 0.5, 0] },
  { name: 'footR', parent: 13, pivot: [0.11, 0.09, 0] },
]);

const B = (name: WardenBone): WardenBone => name;
type P = Placement<WardenBone>;
const at = (
  role: WardenBone,
  x: number,
  y: number,
  z: number,
  pitch?: number,
  roll?: number,
): P => ({
  role,
  at: [x, y, z],
  ...(pitch !== undefined ? { pitch } : {}),
  ...(roll ? { roll } : {}),
});
const style = (colour: Rgb, rest: Omit<Style, 'colour'> = {}): Style => ({ colour, ...rest });

// Palette sampled by eye from the sheet (authored sRGB; the team mask carries only shading).
const CREAM = style([0.78, 0.72, 0.56], { top: [0.88, 0.82, 0.66] });
const OXBLOOD = style([0.3, 0.08, 0.1], { top: [0.42, 0.13, 0.15] });
const STEEL = style([0.3, 0.32, 0.35], { top: [0.58, 0.6, 0.64], material: MATERIAL_METAL });
const BRASS = style([0.5, 0.36, 0.12], { top: [0.82, 0.65, 0.24], material: MATERIAL_METAL });
const LEATHER = style([0.25, 0.15, 0.09], { top: [0.34, 0.21, 0.12] });
const BOOT = style([0.3, 0.2, 0.14], { top: [0.4, 0.28, 0.2] });
const TROUSER = style([0.27, 0.26, 0.26], { top: [0.34, 0.33, 0.32] });
const SKIN = style([0.72, 0.54, 0.42]);
const TEAM = style([0.5, 0.5, 0.5], { top: [0.74, 0.74, 0.74], mask: 1 });

const HALF_PI = Math.PI / 2;

/** Shield centre, on the back (the face looks +z). */
const SHIELD_Y = 1.1;
const SHIELD_Z = 0.21;

export type Lod = 0 | 1;

/**
 * Where the owner's colour goes. `sheet` follows the reference sheet: oxblood is dressing and
 * the team shows only on small trim (helmet band, arm bands, hem, a band on the shield), which
 * the game camera barely sees (4 to 8% of the silhouette). `readable` paints the oxblood
 * cloth (yoke, tabard, shield field) in the team colour, which meets the 30% rule of art doc
 * 1.6 at every heading but departs from the sheet's colours. A product decision.
 */
export type TeamStyle = 'sheet' | 'readable';

/**
 * L1: about 110 triangles, a separate cheap build of the same recipe. Rigid legs and arms (one
 * tube each), one lathe for tabard and coat, a yoke, a helmet and the shield with its steel
 * frame, so the silhouette, the oxblood/cream/steel read and the shield contour survive.
 */
function buildRigL1(team: TeamStyle): Rig<WardenBone> {
  const OX = team === 'readable' ? TEAM : OXBLOOD;
  const rig = new Rig<WardenBone>();
  for (const side of [-1, 1]) {
    const sd = side < 0 ? 'L' : 'R';
    rig.tube(0.04, 0.96, 0.075, 0.1, 4, at(`thigh${sd}` as WardenBone, side * 0.11, 0, 0), TROUSER);
    rig.tube(
      0.9,
      1.46,
      0.055,
      0.07,
      4,
      at(`uArm${sd}` as WardenBone, side * 0.29, 0, 0),
      team === 'readable' ? TEAM : CREAM,
    );
  }
  rig.lathe(
    [
      [0.21, 0.7],
      [0.19, 1.0],
      [0.2, 1.4],
    ],
    4,
    at(B('chest'), 0, 0, 0),
    CREAM,
    { sx: 1.2, sz: 0.86 },
  );
  rig.lathe(
    [
      [0.215, 0.7],
      [0.21, 0.78],
    ],
    4,
    at(B('chest'), 0, 0, 0),
    TEAM,
    { sx: 1.2, sz: 0.86 },
  );
  rig.lathe(
    [
      [0.3, 1.4],
      [0.1, 1.56],
    ],
    4,
    at(B('chest'), 0, 0, 0),
    OX,
    { sz: 0.72 },
  );
  rig.lathe(
    [
      [0.12, 1.66],
      [0.11, 1.78],
      [0, 1.83],
    ],
    4,
    at(B('head'), 0, 0, 0),
    STEEL,
  );
  rig.box([0.54, 0.96, 0.035], at(B('shield'), 0, SHIELD_Y, SHIELD_Z), STEEL);
  rig.box([0.44, 0.86, 0.03], at(B('shield'), 0, SHIELD_Y, SHIELD_Z + 0.025), OX);
  rig.box([0.44, 0.16, 0.034], at(B('shield'), 0, SHIELD_Y + 0.35, SHIELD_Z + 0.025), TEAM);
  return rig;
}

let unwrapTable: WardenUnwrap | undefined;
/**
 * Registers the revision 10 UV table (`wardenUnwrap.ts`, about 12 KB gzipped). The lab calls it, so
 * the game entry does not carry the table.
 */
export function setWardenUnwrap(table: WardenUnwrap): void {
  unwrapTable = table;
}

function buildRig(lod: Lod, team: TeamStyle, rev: number): Rig<WardenBone> {
  if (lod === 1) return buildRigL1(team);
  if (rev >= 10) {
    // Revision 10: the game mesh again, unwrapped for the baked maps.
    if (!unwrapTable) throw new Error('Warden revision 10 needs setWardenUnwrap() first');
    const rig = buildRigLow(team);
    unwrapRig(rig, unwrapTable);
    return rig;
  }
  if (rev >= 9) return buildRigLow(team);
  if (rev >= 5) return buildRigOrganic(team, rev);
  if (rev >= 1) return buildRigRev(team, rev);
  const OX = team === 'readable' ? TEAM : OXBLOOD;
  const hi = true;
  const rig = new Rig<WardenBone>();
  const seg = hi ? 8 : 5;
  const limb = hi ? 6 : 4;

  for (const side of [-1, 1]) {
    const sd = side < 0 ? 'L' : 'R';
    const thigh = B(`thigh${sd}` as WardenBone);
    const shin = B(`shin${sd}` as WardenBone);
    const foot = B(`foot${sd}` as WardenBone);
    const uArm = B(`uArm${sd}` as WardenBone);
    const fArm = B(`fArm${sd}` as WardenBone);
    const lx = side * 0.11;
    const ax = side * 0.28;

    // Legs: dark wool trousers, steel greaves with brass straps, boots.
    rig.tube(0.5, 0.96, 0.08, 0.1, limb, at(thigh, lx, 0, 0), TROUSER);
    rig.tube(0.1, 0.5, 0.068, 0.08, limb, at(shin, lx, 0, 0), STEEL);
    if (hi) {
      rig.box([0.11, 0.1, 0.07], at(shin, lx, 0.5, -0.07), STEEL);
      rig.tube(0.27, 0.3, 0.075, 0.075, limb, at(shin, lx, 0, 0), BRASS);
      rig.box([0.125, 0.1, 0.27], at(foot, lx, 0.05, -0.05), BOOT);
      rig.tube(0.09, 0.13, 0.06, 0.062, limb, at(shin, lx, 0, 0), BOOT);
    } else {
      rig.box([0.12, 0.1, 0.26], at(foot, lx, 0.05, -0.05), BOOT);
    }

    // Arms: quilted sleeve with a team band, steel vambrace, bare hand.
    rig.tube(
      -0.32,
      0,
      0.066,
      0.08,
      limb,
      at(uArm, ax, 1.46, 0),
      team === 'readable' ? TEAM : CREAM,
    );
    rig.tube(-0.22, -0.15, 0.07, 0.073, limb, at(uArm, ax, 1.46, 0), TEAM);
    rig.tube(-0.2, 0, 0.058, 0.064, limb, at(fArm, ax + side * 0.02, 1.14, 0), STEEL);
    if (hi) {
      rig.ellipsoid([0.04, 0.06, 0.035], 5, 4, at(fArm, ax + side * 0.02, 0.88, 0), SKIN);
      rig.tube(-0.1, -0.07, 0.056, 0.056, limb, at(fArm, ax + side * 0.02, 1.14, 0), BRASS);
    }
  }

  // Tabard skirt (hips) with a team hem, coat (spine, chest), belt and pouch.
  rig.lathe(
    [
      [0.208, 0.7],
      [0.2, 0.86],
      [0.172, 1.0],
    ],
    seg,
    at(B('hips'), 0, 0, 0),
    OX,
    { sx: 1.2, sz: 0.86 },
  );
  rig.lathe(
    [
      [0.21, 0.7],
      [0.208, 0.76],
    ],
    seg,
    at(B('hips'), 0, 0, 0),
    TEAM,
    { sx: 1.2, sz: 0.86 },
  );
  rig.lathe(
    [
      [0.172, 1.0],
      [0.2, 1.14],
      [0.205, 1.28],
    ],
    seg,
    at(B('spine'), 0, 0, 0),
    CREAM,
    { sx: 1.2, sz: 0.86 },
  );
  rig.lathe(
    [
      [0.205, 1.28],
      [0.215, 1.4],
      [0.19, 1.52],
    ],
    seg,
    at(B('chest'), 0, 0, 0),
    CREAM,
    { sx: 1.2, sz: 0.86 },
  );
  rig.tube(0.99, 1.06, 0.2, 0.2, seg, at(B('spine'), 0, 0, 0), LEATHER, { sx: 1.22, sz: 0.88 });
  rig.box([0.1, 0.12, 0.07], at(B('spine'), 0.27, 0.99, -0.05), LEATHER);
  if (hi) rig.box([0.07, 0.06, 0.02], at(B('spine'), 0, 1.025, -0.16), BRASS);

  // Yoke: two oxblood shoulder panels with brass sun roundels, collar and chest harness.
  for (const side of [-1, 1])
    rig.box([0.22, 0.13, 0.34], at(B('chest'), side * 0.19, 1.46, 0), OX, { top: 0.75 });
  rig.tube(1.52, 1.6, 0.078, 0.07, hi ? 6 : 4, at(B('chest'), 0, 0, 0), CREAM);
  if (hi) {
    for (const side of [-1, 1]) {
      rig.box([0.07, 0.02, 0.07], at(B('chest'), side * 0.2, 1.545, 0), BRASS);
      rig.box(
        [0.035, 0.42, 0.012],
        at(B('chest'), side * 0.07, 1.25, -0.17, 0, side * 0.4),
        LEATHER,
      );
    }
  }

  // Head: face, helmet with brim and a team band.
  rig.tube(1.5, 1.58, 0.045, 0.045, 5, at(B('head'), 0, 0, 0), SKIN);
  rig.ellipsoid([0.085, 0.1, 0.095], hi ? 6 : 4, hi ? 5 : 3, at(B('head'), 0, 1.66, 0), SKIN);
  rig.lathe(
    [
      [0.118, 1.65],
      [0.125, 1.72],
      [0.09, 1.8],
      [0, 1.83],
    ],
    hi ? 8 : 5,
    at(B('head'), 0, 0, 0),
    STEEL,
  );
  rig.lathe(
    [
      [0.165, 1.665],
      [0.12, 1.69],
    ],
    hi ? 8 : 5,
    at(B('head'), 0, 0, -0.01),
    STEEL,
    { sz: 1.15 },
  );
  rig.lathe(
    [
      [0.128, 1.7],
      [0.126, 1.74],
    ],
    hi ? 8 : 5,
    at(B('head'), 0, 0, 0),
    TEAM,
  );

  // The sun shield on its socket: steel frame, field, brass boss and rays.
  rig.box([0.54, 0.96, 0.035], at(B('shield'), 0, SHIELD_Y, SHIELD_Z), STEEL);
  rig.box([0.44, 0.86, 0.03], at(B('shield'), 0, SHIELD_Y, SHIELD_Z + 0.025), OX);
  rig.box([0.44, 0.12, 0.034], at(B('shield'), 0, SHIELD_Y + 0.37, SHIELD_Z + 0.025), TEAM);
  if (hi) {
    rig.lathe(
      [
        [0.085, 0],
        [0.07, 0.035],
        [0, 0.06],
      ],
      8,
      at(B('shield'), 0, SHIELD_Y, SHIELD_Z + 0.04, HALF_PI),
      BRASS,
    );
    for (let i = 0; i < 4; i++) {
      rig.box(
        [0.018, 0.4, 0.008],
        at(B('shield'), 0, SHIELD_Y, SHIELD_Z + 0.042, 0, (i * Math.PI) / 4),
        BRASS,
      );
    }
    for (const sy of [-1, 1])
      for (const sx of [-1, 1])
        rig.box(
          [0.06, 0.06, 0.045],
          at(B('shield'), sx * 0.25, SHIELD_Y + sy * 0.47, SHIELD_Z),
          BRASS,
        );
  }
  return rig;
}

/** The few-dozen-triangle body that casts the sun shadow of L1 soldiers. */
function buildProxyRig(): Rig<WardenBone> {
  const rig = new Rig<WardenBone>();
  rig.box([0.4, 0.9, 0.26], at(B('spine'), 0, 1.15, 0), CREAM);
  rig.box([0.3, 0.8, 0.3], at(B('thighL'), 0, 0.4, 0), TROUSER);
  rig.box([0.5, 0.96, 0.05], at(B('shield'), 0, SHIELD_Y, SHIELD_Z), STEEL);
  return rig;
}

// ---------------------------------------------------------------------------------------
// Motion

const TAU = Math.PI * 2;
const idx = (n: WardenBone): number => WARDEN_SKELETON.index(n);
const I = {
  hips: idx('hips'),
  spine: idx('spine'),
  chest: idx('chest'),
  head: idx('head'),
  shield: idx('shield'),
  uArm: [idx('uArmL'), idx('uArmR')] as const,
  fArm: [idx('fArmL'), idx('fArmR')] as const,
  thigh: [idx('thighL'), idx('thighR')] as const,
  shin: [idx('shinL'), idx('shinR')] as const,
  foot: [idx('footL'), idx('footR')] as const,
};
export const GROUND_BONES: readonly number[] = [I.foot[0], I.foot[1]];

export type Stance = 'carry' | 'brace';

/** Shield socket pose: 0 carried on the back, 1 braced in front (yaw round the shoulder plus slide). */
function shieldSwing(out: PoseBuffer, t: number): void {
  const e = t * t * (3 - 2 * t);
  out.addRot(I.shield, 0, Math.PI * e, 0);
  out.addPos(I.shield, 0.62 * e, 0.0, -0.12 * e);
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

function legs(out: PoseBuffer, phase: number, stride: number, lift: number): void {
  for (let s = 0; s < 2; s++) {
    const f = phase + s * Math.PI;
    const swing = stride * Math.sin(f);
    const flex = lift * Math.max(0, Math.cos(f - 0.35)) ** 2 + 0.06;
    out.addRot(I.thigh[s]!, swing, 0, 0);
    out.addRot(I.shin[s]!, -flex, 0, 0);
    // Keep the foot level: undo the thigh and shin, with a little toe-off at the back.
    out.addRot(I.foot[s]!, -(swing - flex) * 0.9 + 0.1 * Math.max(0, -Math.sin(f)), 0, 0);
  }
}

/** The Warden's motions in a given stance (see docs/art/procedural-unit-plan.md). */
export function wardenMotion(stance: Stance, rev: number = WARDEN_GAME_REVISION): Motion {
  const braced = stance === 'brace' ? 1 : 0;
  return (clip, p, out) => {
    const th = TAU * p;
    out.addRot(I.shield, 0, 0, 0);
    if (braced) shieldSwing(out, 1);
    switch (clip) {
      case 0: {
        // Idle: breathing, a slow weight shift and a look about. Braced, the knees bend and the
        // shoulders drop behind the shield.
        const breath = Math.sin(th);
        out.addRot(I.chest, -0.02 * breath - 0.06 * braced, 0, 0);
        out.addRot(I.spine, -0.1 * braced, 0, 0.012 * Math.sin(th));
        out.addRot(I.head, 0, 0.12 * Math.sin(th), 0);
        out.addRot(I.hips, 0, 0, 0.015 * Math.sin(th));
        out.addPos(I.hips, 0.012 * Math.sin(th), 0, 0);
        for (let s = 0; s < 2; s++) {
          const sign = s === 0 ? 1 : -1;
          if (rev >= 1 && !braced) {
            // The sheet's A-stance: legs and arms angled out (left is -x, so roll the other way).
            out.addRot(I.thigh[s]!, 0, 0, -sign * 0.12);
            out.addRot(I.uArm[s]!, 0, 0, -sign * 0.04);
            out.addRot(I.fArm[s]!, 0, 0, -sign * 0.1);
            // Toes angled out, as on the sheet.
            if (rev >= 2) out.addRot(I.foot[s]!, 0, sign * 0.22, 0);
          }
          out.addRot(I.uArm[s]!, 0.05 * sign * breath - braced * 0.5, 0, 0);
          out.addRot(I.fArm[s]!, 0.12 + braced * 0.9, 0, 0);
          out.addRot(I.thigh[s]!, 0.04 + braced * 0.35, 0, 0);
          out.addRot(I.shin[s]!, -0.08 - braced * 0.7, 0, 0);
          out.addRot(I.foot[s]!, 0.04 + braced * 0.35, 0, 0);
        }
        break;
      }
      case 1: {
        // Walk: a heel-to-toe gait. The grounding step in the bake plants the lowest sole, so
        // the hips bob follows from the leg geometry. Braced, a short crouched shuffle.
        const stride = braced ? 0.26 : 0.42;
        legs(out, th, stride, braced ? 0.5 : 0.95);
        out.addRot(I.spine, -0.06 - 0.1 * braced, 0.1 * Math.sin(th), 0);
        out.addRot(I.chest, 0, -0.12 * Math.sin(th), 0.02 * Math.sin(th));
        out.addRot(I.head, 0, 0.02 * Math.sin(th), 0);
        out.addRot(I.hips, 0, -0.08 * Math.sin(th), 0.03 * Math.cos(th));
        out.addPos(I.hips, 0, -0.03 * braced, 0);
        for (let s = 0; s < 2; s++) {
          const sign = s === 0 ? 1 : -1;
          const arm = sign * Math.sin(th);
          out.addRot(I.uArm[s]!, braced ? -0.5 : 0.38 * arm, 0, 0);
          out.addRot(I.fArm[s]!, braced ? 0.9 : 0.2 + 0.25 * Math.max(0, arm), 0, 0);
        }
        break;
      }
      case 2: {
        // Attack: wind up the shoulder, a driving step-and-shove with the arms, recover.
        // Braced, the shield bashes forward from the braced line.
        const wind = smooth(p / 0.3) * (1 - smooth((p - 0.3) / 0.1));
        const strike = smooth((p - 0.3) / 0.15) * (1 - smooth((p - 0.55) / 0.35));
        out.addRot(
          I.chest,
          0.12 * wind - 0.2 * strike - 0.06 * braced,
          -0.35 * wind + 0.45 * strike,
          0,
        );
        out.addRot(I.spine, 0.05 * wind - 0.14 * strike - 0.1 * braced, 0, 0);
        out.addRot(I.head, 0.05 * strike, 0, 0);
        out.addPos(I.hips, 0, -0.04 * strike, -0.28 * strike + 0.06 * wind);
        out.addRot(I.thigh[0]!, 0.7 * strike - 0.15 * wind + braced * 0.2, 0, 0);
        out.addRot(I.shin[0]!, -0.35 * strike, 0, 0);
        out.addRot(I.foot[0]!, -0.3 * strike, 0, 0);
        out.addRot(I.thigh[1]!, -0.5 * strike + 0.2 * wind, 0, 0);
        out.addRot(I.shin[1]!, -0.2 - 0.25 * strike, 0, 0);
        for (let s = 0; s < 2; s++) {
          const sign = s === 0 ? 1 : -1;
          out.addRot(
            I.uArm[s]!,
            (-0.6 + 1.5 * strike) * (braced ? 1 : 1) + 0.5 * wind * sign * 0 - braced * 0.5,
            0,
            0,
          );
          out.addRot(I.fArm[s]!, 0.9 - 0.5 * strike + 0.5 * braced, 0, 0);
        }
        if (braced) out.addPos(I.shield, 0, 0, -0.18 * strike);
        break;
      }
      default: {
        // Die: stagger, buckle at the knees and topple backwards, the shield thrown wide
        // (carried on the back it cushions the fall). Ends flat and holds.
        const e = smooth(p);
        const buckle = smooth(p / 0.45);
        out.addRot(I.hips, 0, 0, 0);
        out.addRot(I.thigh[0]!, 0.6 * buckle - 0.3 * e, 0, 0);
        out.addRot(I.shin[0]!, -1.3 * buckle + 1.0 * e, 0, 0);
        out.addRot(I.thigh[1]!, 0.3 * buckle + 0.1 * e, 0, 0);
        out.addRot(I.shin[1]!, -0.8 * buckle + 0.6 * e, 0, 0);
        out.addRot(I.spine, 0.35 * e, 0, 0);
        out.addRot(I.chest, 0.2 * e, 0.2 * e, 0);
        out.addRot(I.head, 0.3 * e, 0, 0);
        out.addRot(I.uArm[0]!, 1.2 * e, 0, -0.5 * e);
        out.addRot(I.uArm[1]!, 1.5 * e, 0, 0.6 * e);
        out.addRot(I.fArm[0]!, 0.5 * e, 0, 0);
        out.addRot(I.fArm[1]!, 0.7 * e, 0, 0);
        // Topple: rotate the whole body about the heels (the hips bone carries the body, so
        // rotate it about its own pivot and lower it as it tips).
        out.addRot(I.hips, (Math.PI / 2) * smooth((p - 0.25) / 0.75), 0, 0);
        out.addPos(
          I.hips,
          0,
          -0.55 * smooth((p - 0.25) / 0.75) - 0.2 * buckle,
          0.45 * smooth((p - 0.25) / 0.75),
        );
      }
    }
  };
}

const cache = new Map<string, UnitAsset>();

/** Bakes the Warden without the cache (tests compare two fresh bakes byte for byte). */
export function bakeWarden(
  lod: Lod,
  stance: Stance,
  team: TeamStyle = 'sheet',
  rev: number = WARDEN_GAME_REVISION,
): UnitAsset {
  const baked = bakeSkeleton(buildRig(lod, team, rev), WARDEN_SKELETON, wardenMotion(stance, rev), {
    groundBones: GROUND_BONES,
  });
  // The low revision maps its quilting, weave, grain and wear from the shared detail atlas (L0 only).
  // Revision 10 samples baked maps instead (the lab binds them), so it carries no shared detail atlas.
  return rev === 9 && lod === 0 && baked.uvs ? { ...baked, detail: detailAtlas() } : baked;
}

let atlas: ReturnType<typeof createDetailAtlas> | undefined;
function detailAtlas(): ReturnType<typeof createDetailAtlas> {
  atlas ??= createDetailAtlas();
  return atlas;
}

/**
 * Builds the Warden at `lod` in `stance`. L1 is a separate cheaper build of the same recipe
 * (not decimation), keeping the shield contour. Cached: the result is immutable.
 */
export function buildWarden(
  lod: Lod = 0,
  stance: Stance = 'carry',
  team: TeamStyle = 'sheet',
  rev: number = WARDEN_GAME_REVISION,
): UnitAsset {
  const key = `${lod}${stance}${team}${rev}`;
  let asset = cache.get(key);
  if (!asset) {
    asset = bakeWarden(lod, stance, team, rev);
    cache.set(key, asset);
  }
  return asset;
}

/** The three meshes `UnitRenderer.setUnitAssets` takes: L0, L1 and the shadow proxy. */
export function buildWardenSet(stance: Stance = 'carry', team: TeamStyle = 'sheet'): UnitAssetSet {
  return {
    l0: buildWarden(0, stance, team),
    l1: buildWarden(1, stance, team),
    proxy: bakeSkeleton(buildProxyRig(), WARDEN_SKELETON, wardenMotion(stance), {
      groundBones: GROUND_BONES,
    }),
  };
}
