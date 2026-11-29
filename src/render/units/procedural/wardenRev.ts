import { MATERIAL_METAL, type Placement, type Rgb, Rig, type Style } from '../kit';
import type { TeamStyle, WardenBone } from './warden';

/**
 * Refinement revisions of the Warden's L0 model, each a cumulative pass against the reference
 * sheet (docs/art/procedural-unit-plan.md, "Refinement passes"):
 *
 * - 1: proportions, stance, palette and the shield's size, measured off the sheet
 * - 2: legs: bloused trousers, greaves with straps, knee cops, boots with cuff, toe cap and heel
 * - 3: torso: quilted channels, suspender straps, belt, pouch, yoke roundels, collar, sleeves
 * - 4: head, hands and shield finish: comb, cheek guards, face, thumbs, brackets, boss and rays
 *
 * Revision 0 is the original build in `warden.ts`, kept for comparison. Measurements are in
 * metres from the front and side panels of `halden-wardens.png` (scale: helmet top to sole is
 * 1.83 m; 519 px per metre on the sheet at 2x).
 */

/**
 * The revision the game (bench swap, `buildWardenSet`) uses by default: the latest one inside the
 * 800-triangle L0 budget. Later revisions are over it and wait on the product owner's decision.
 */
export const WARDEN_GAME_REVISION = 1;
export const WARDEN_REVISIONS = 10; // passes released so far (10: baked maps on the revision 9 mesh)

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
const HALF_PI = Math.PI / 2;

// Palette matched to the sheet's materials (authored sRGB; lit values come out darker).
const CREAM = style([0.8, 0.7, 0.52], { top: [0.9, 0.8, 0.62] });
const OXBLOOD = style([0.4, 0.15, 0.16], { top: [0.5, 0.21, 0.22] });
const STEEL = style([0.3, 0.31, 0.33], { top: [0.54, 0.55, 0.58], material: MATERIAL_METAL });
const BRASS = style([0.52, 0.38, 0.14], { top: [0.84, 0.67, 0.26], material: MATERIAL_METAL });
const LEATHER = style([0.3, 0.19, 0.12], { top: [0.4, 0.26, 0.16] });
const BOOT = style([0.28, 0.19, 0.13], { top: [0.4, 0.28, 0.2] });
const TROUSER = style([0.18, 0.17, 0.15], { top: [0.26, 0.24, 0.22] });
const SKIN = style([0.72, 0.54, 0.42]);
const TEAM = style([0.5, 0.5, 0.5], { top: [0.74, 0.74, 0.74], mask: 1 });

/** The Warden at L0 for revisions 1 to 4 (see the header). */
export function buildRigRev(team: TeamStyle, rev: number): Rig<WardenBone> {
  const OX = team === 'readable' ? TEAM : OXBLOOD;
  const SLEEVE = team === 'readable' ? TEAM : CREAM;
  const r2 = rev >= 2;
  const r3 = rev >= 3;
  const r4 = rev >= 4;
  const rig = new Rig<WardenBone>();
  const body = { sx: 0.98, sz: 0.78 };
  const tz = -0.02; // the coat sits 2 cm forward of the leg line (side panel)

  for (const side of [-1, 1]) {
    const sd = side < 0 ? 'L' : 'R';
    const thigh = `thigh${sd}` as WardenBone;
    const shin = `shin${sd}` as WardenBone;
    const foot = `foot${sd}` as WardenBone;
    const uArm = `uArm${sd}` as WardenBone;
    const fArm = `fArm${sd}` as WardenBone;
    const lx = side * 0.11;
    const ax = side * 0.27;

    // Legs. Greaves are stout (radius 0.085 to 0.095) and run from the boot cuff to the knee cop.
    if (r2) {
      // Bloused trousers: gather over the greave top.
      rig.lathe(
        [
          [0.09, 0.46],
          [0.125, 0.56],
          [0.12, 0.7],
          [0.105, 0.98],
        ],
        6,
        at(thigh, lx, 0, 0.012),
        TROUSER,
        { sz: 0.88 },
      );
    } else {
      rig.tube(0.5, 0.98, 0.095, 0.12, 6, at(thigh, lx, 0, 0), TROUSER);
    }
    if (r2) {
      // Greave: tapers from a 0.06 m ankle to a 0.095 m calf, flared knee cop above, three
      // buckled straps, then the boot with cuff, tapered body, toe cap and heel.
      rig.tube(0.11, 0.42, 0.062, 0.096, 8, at(shin, lx, 0, 0.01), STEEL, { sx: 0.9, sz: 1.05 });
      rig.lathe(
        [
          [0.098, 0.4],
          [0.118, 0.46],
          [0.124, 0.53],
        ],
        8,
        at(shin, lx, 0, 0.01),
        STEEL,
        { sx: 0.95, sz: 0.98 },
      );
      for (const sy of [0.2, 0.3, 0.38])
        rig.tube(
          sy,
          sy + 0.03,
          0.062 + (sy - 0.11) * 0.11,
          0.065 + (sy - 0.11) * 0.11,
          6,
          at(shin, lx, 0, 0.01),
          LEATHER,
          { sx: 0.95, sz: 1.1 },
        );
      rig.tube(0.09, 0.15, 0.078, 0.082, 6, at(shin, lx, 0, 0.01), BOOT);
      rig.box([0.12, 0.085, 0.3], at(foot, lx, 0.042, -0.055), BOOT, { top: 0.82 });
      rig.box([0.1, 0.05, 0.1], at(foot, lx, 0.03, -0.15), LEATHER);
      rig.box([0.1, 0.03, 0.09], at(foot, lx, 0.015, 0.06), STEEL);
    } else {
      rig.tube(0.11, 0.5, 0.1, 0.108, 6, at(shin, lx, 0, 0.01), STEEL, { sx: 0.88, sz: 1 });
      rig.box([0.13, 0.08, 0.3], at(foot, lx, 0.04, -0.05), BOOT);
      rig.box([0.13, 0.1, 0.09], at(shin, lx, 0.49, -0.07), STEEL);
    }

    // Arms: puffy quilted sleeve, oxblood cuff with a team band, steel vambrace, hand.
    rig.lathe(
      [
        [0.05, 0.0],
        [0.078, -0.06],
        [0.082, -0.16],
        [0.07, -0.26],
        [0.062, -0.3],
      ],
      r3 ? 8 : 6,
      at(uArm, ax, 1.46, 0),
      SLEEVE,
      r3 ? { ridges: 0.008, ridgeCount: 4, grooves: 0.4 } : {},
    );
    rig.tube(-0.36, -0.29, 0.066, 0.068, 6, at(uArm, ax, 1.46, 0), TEAM);
    rig.tube(-0.2, 0.03, 0.062, 0.07, 6, at(fArm, ax + side * 0.03, 1.14, 0), STEEL);
    rig.ellipsoid([0.04, 0.065, 0.035], 5, 4, at(fArm, ax + side * 0.03, 0.9, 0), SKIN);
    if (r3) rig.tube(-0.12, -0.08, 0.066, 0.066, 6, at(fArm, ax + side * 0.03, 1.14, 0), BRASS);
    if (r4)
      rig.box([0.022, 0.05, 0.03], at(fArm, ax + side * 0.03 - side * 0.04, 0.92, -0.025), SKIN);
  }

  // Tabard skirt in the hips bone (hem at 0.64 m, flared to 0.27 m each side), team hem band.
  rig.lathe(
    [
      [0.27, 0.64],
      [0.245, 0.75],
      [0.22, 0.88],
      [0.2, 0.96],
    ],
    8,
    at('hips', 0, 0, tz - 0.01),
    OX,
    { sx: 1.0, sz: 0.72 },
  );
  rig.lathe(
    [
      [0.272, 0.64],
      [0.262, 0.69],
    ],
    8,
    at('hips', 0, 0, tz - 0.01),
    TEAM,
    { sx: 1.0, sz: 0.72 },
  );
  // Quilted coat: cream, hem at 0.86 m, half-width about 0.2 m. Rev 3 scallops it into channels.
  const coatSeg = r3 ? 12 : 8;
  const channel = r3 ? 0.01 : 0;
  const groove = r3 ? 0.3 : 0;
  rig.lathe(
    [
      [0.225, 0.86],
      [0.21, 1.08],
      [0.205, 1.28],
    ],
    coatSeg,
    at('spine', 0, 0, tz),
    CREAM,
    { ...body, ridges: channel, ridgeCount: 6, grooves: groove },
  );
  rig.lathe(
    [
      [0.205, 1.28],
      [0.205, 1.42],
      [0.17, 1.5],
    ],
    coatSeg,
    at('chest', 0, 0, tz),
    CREAM,
    { ...body, ridges: channel, ridgeCount: 6, grooves: groove },
  );
  // Belt at 1.08 to 1.14 m, buckle, and the pouch on the right hip.
  rig.tube(1.08, 1.14, 0.21, 0.21, 8, at('spine', 0, 0, tz), LEATHER, body);
  rig.box([r3 ? 0.1 : 0.07, r3 ? 0.085 : 0.075, 0.02], at('spine', 0, 1.11, -0.17), BRASS);
  if (r3) rig.box([0.05, 0.05, 0.024], at('spine', 0, 1.11, -0.17), LEATHER);
  rig.box([0.13, 0.16, 0.075], at('spine', 0.2, 1.03, -0.17), LEATHER);
  if (r3) rig.box([0.135, 0.05, 0.08], at('spine', 0.2, 1.1, -0.17), LEATHER);

  // Yoke: two oxblood shoulder panels (0.27 m out), brass roundels, straps, standing collar.
  for (const side of [-1, 1]) {
    rig.box([0.19, 0.1, 0.32], at('chest', side * 0.17, 1.45, tz), OX, { top: 0.8 });
    if (r3) {
      rig.box([0.06, 0.06, 0.012], at('chest', side * 0.17, 1.45, -0.164), BRASS);
      rig.box([0.035, 0.38, 0.012], at('chest', side * 0.13, 1.28, -0.178), LEATHER);
    }
  }
  if (r3) rig.box([0.12, 0.03, 0.012], at('chest', 0, 1.46, -0.17), LEATHER);
  rig.tube(1.5, 1.6, 0.09, 0.085, 8, at('chest', 0, 0, tz), CREAM);

  // Head: a face under a helmet whose dome is about 0.2 m wide.
  rig.tube(1.5, 1.58, 0.045, 0.045, 5, at('head', 0, 0, -0.04), SKIN);
  rig.ellipsoid([0.08, 0.1, 0.09], 6, 5, at('head', 0, 1.64, -0.04), SKIN);
  rig.lathe(
    [
      [0.102, 1.67],
      [0.106, 1.73],
      [0.085, 1.79],
      [0, 1.83],
    ],
    8,
    at('head', 0, 0, -0.04),
    // Readable: a cloth cover in the owner's colour over the steel (the camera looks down on it).
    team === 'readable' ? TEAM : STEEL,
  );
  rig.lathe(
    [
      [0.14, 1.675],
      [0.106, 1.7],
    ],
    8,
    at('head', 0, 0, -0.05),
    STEEL,
    { sz: 1.1 },
  );
  rig.lathe(
    [
      [0.108, 1.705],
      [0.106, 1.74],
    ],
    8,
    at('head', 0, 0, -0.04),
    TEAM,
  );
  if (r4) {
    // Brass comb along the dome, cheek guards, nose and brow.
    rig.box([0.012, 0.03, 0.2], at('head', 0, 1.815, -0.04), BRASS);
    for (const side of [-1, 1])
      rig.box([0.012, 0.07, 0.1], at('head', side * 0.098, 1.635, -0.05), STEEL);
    rig.box([0.03, 0.045, 0.04], at('head', 0, 1.635, -0.13), SKIN);
  }

  // The sun shield: 0.58 x 0.95 m, 0.13 m deep frame behind the back (z 0.115 to 0.245).
  rig.box([0.58, 0.95, 0.13], at('shield', 0, 1.115, 0.18), STEEL);
  rig.box([0.46, 0.83, 0.03], at('shield', 0, 1.115, 0.243), OX);
  rig.box([0.46, 0.12, 0.034], at('shield', 0, 1.115 + 0.35, 0.243), TEAM);
  rig.lathe(
    [
      [0.085, 0],
      [0.07, 0.035],
      [0, 0.06],
    ],
    8,
    at('shield', 0, 1.115, 0.255, HALF_PI),
    BRASS,
  );
  for (let i = 0; i < (r4 ? 3 : 2); i++) {
    rig.box(
      [0.018, 0.4, 0.008],
      at('shield', 0, 1.115, 0.259, 0, (i * Math.PI) / (r4 ? 3 : 2)),
      BRASS,
    );
  }
  if (r4) {
    for (const sy of [-1, 1])
      for (const sx of [-1, 1])
        rig.box([0.07, 0.07, 0.14], at('shield', sx * 0.27, 1.115 + sy * 0.46, 0.18), BRASS);
  }
  return rig;
}
