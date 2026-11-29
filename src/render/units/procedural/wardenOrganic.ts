import {
  type LoftSection,
  MATERIAL_METAL,
  type Placement,
  type Rgb,
  Rig,
  type Style,
} from '../kit';
import type { TeamStyle, WardenBone } from './warden';

/**
 * Shaping revisions 5 to 8 of the Warden's L0 model. Revisions 1 to 4 add parts to a model made of
 * boxes and short lathes, and read blocky. These build every form as a loft: a smooth skin through
 * elliptical cross-sections traced from the front and side panels of `halden-wardens.png`
 * (scale: 517 px per metre on the 660 x 1000 panel crops, floor at y = 972, centre line at
 * x = 311). The sections carry the contour, the colour bands and the quilting.
 *
 * - 5: every form re-based on lofts: coat, skirt, trousers, greaves, sleeves, hands, head, helmet
 *   and the shield slab, with smooth normals and rounded sections
 * - 6: legs and hands: knee cops, curved straps, boots with a toe box, welt and heel, fingers, thumbs
 * - 7: torso surface: quilted channels, shoulder yoke, suspenders, belt and pouch, gathered sleeves
 * - 8: head and shield: helmet profile and brim, cheek guards, comb, face; shield frame, panel, bosses
 *
 * The triangle budget is deliberately ignored for these passes, as the product owner asked.
 */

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

const CREAM = style([0.8, 0.7, 0.52], { top: [0.9, 0.8, 0.62] });
const OXBLOOD = style([0.4, 0.15, 0.16], { top: [0.5, 0.21, 0.22] });
const STEEL = style([0.3, 0.31, 0.33], { top: [0.54, 0.55, 0.58], material: MATERIAL_METAL });
const BRASS = style([0.52, 0.38, 0.14], { top: [0.84, 0.67, 0.26], material: MATERIAL_METAL });
const LEATHER = style([0.2, 0.125, 0.08], { top: [0.28, 0.18, 0.11] });
const BOOT = style([0.28, 0.19, 0.13], { top: [0.4, 0.28, 0.2] });
const TROUSER = style([0.18, 0.17, 0.15], { top: [0.26, 0.24, 0.22] });
const SKIN = style([0.72, 0.54, 0.42], { top: [0.8, 0.62, 0.5] });
const TEAM = style([0.5, 0.5, 0.5], { top: [0.74, 0.74, 0.74], mask: 1 });

/** Section shorthand: height, half-width, half-depth, forward offset (negative z), extras. */
const S = (
  y: number,
  rx: number,
  rz: number,
  cz = 0,
  extra: Partial<LoftSection> = {},
): LoftSection => ({ y, rx, rz, cz, ...extra });

export function buildRigOrganic(team: TeamStyle, rev: number): Rig<WardenBone> {
  const OX = team === 'readable' ? TEAM : OXBLOOD;
  const SLEEVE = team === 'readable' ? TEAM : CREAM;
  const p6 = rev >= 6;
  const p7 = rev >= 7;
  const p8 = rev >= 8;
  const rig = new Rig<WardenBone>();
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

    // Trousers: bloused wool, gathered at the hip and again where they tuck into the greave.
    rig.loft(
      [
        S(0.47, 0.082, 0.085, 0.012),
        S(0.52, 0.098, 0.1, 0.012),
        S(0.58, 0.118, 0.116, 0.008),
        S(0.66, 0.13, 0.12, 0.004),
        S(0.76, 0.128, 0.118, 0),
        S(0.88, 0.125, 0.115, 0),
        S(0.98, 0.115, 0.108, 0),
      ],
      14,
      at(thigh, lx, 0, 0),
      TROUSER,
    );

    // Greave: tapered steel shin, ankle 0.06 m to calf 0.092 m, in front of the leg line.
    rig.loft(
      [
        S(0.1, 0.058, 0.062, 0.006),
        S(0.18, 0.062, 0.068, 0.008),
        S(0.28, 0.075, 0.08, 0.01),
        S(0.38, 0.088, 0.09, 0.008),
        S(0.46, 0.09, 0.092, 0.004),
      ],
      14,
      at(shin, lx, 0, 0),
      STEEL,
    );
    // Knee cop: a domed plate flaring over the top of the greave.
    rig.loft(
      p6
        ? [
            S(0.37, 0.092, 0.096, -0.004),
            S(0.42, 0.104, 0.108, -0.02),
            S(0.48, 0.108, 0.108, -0.034),
            S(0.53, 0.098, 0.092, -0.04),
            S(0.56, 0.074, 0.06, -0.044),
          ]
        : [S(0.38, 0.092, 0.096, 0), S(0.46, 0.102, 0.1, -0.01), S(0.54, 0.09, 0.088, -0.01)],
      14,
      at(shin, lx, 0, 0),
      STEEL,
    );
    if (p6) {
      // Three buckled leather straps following the greave's taper.
      for (const sy of [0.2, 0.3, 0.385]) {
        const k = (sy - 0.1) / 0.36;
        const rxs = 0.062 + k * 0.03 + 0.006;
        const rzs = 0.068 + k * 0.024 + 0.006;
        rig.loft(
          [
            S(sy - 0.015, rxs, rzs, 0.008),
            S(sy, rxs + 0.002, rzs + 0.002, 0.008),
            S(sy + 0.015, rxs, rzs, 0.008),
          ],
          14,
          at(shin, lx, 0, 0),
          LEATHER,
        );
        rig.loft(
          [S(sy - 0.012, 0.014, 0.012, 0), S(sy + 0.012, 0.014, 0.012, 0)],
          8,
          at(shin, lx - side * 0.058 - side * k * 0.03, 0, -0.07 - k * 0.02),
          BRASS,
        );
      }
    }

    // Boot: a shaft under the greave, then a foot loft running heel to toe.
    rig.loft(
      [
        S(0.06, 0.068, 0.072, 0.004),
        S(0.11, 0.074, 0.078, 0.002),
        S(0.16, 0.078, 0.082, 0.002),
        S(0.19, 0.082, 0.086, 0.002),
      ],
      14,
      at(shin, lx, 0, 0),
      BOOT,
    );
    rig.loft(
      p6
        ? [
            S(-0.095, 0.04, 0.04, 0.045),
            S(-0.075, 0.05, 0.064, 0.064),
            S(-0.03, 0.054, 0.07, 0.07),
            S(0.03, 0.054, 0.056, 0.058),
            S(0.1, 0.056, 0.04, 0.042),
            S(0.165, 0.057, 0.034, 0.035),
            S(0.215, 0.048, 0.028, 0.028),
            S(0.238, 0.03, 0.018, 0.02),
          ]
        : [
            S(-0.09, 0.044, 0.05, 0.05),
            S(-0.03, 0.052, 0.07, 0.07),
            S(0.1, 0.056, 0.042, 0.042),
            S(0.22, 0.046, 0.028, 0.028),
          ],
      14,
      at(foot, lx, 0, 0.0, -HALF_PI),
      BOOT,
      { capTop: true, capBottom: true },
    );
    if (p6) {
      // Sole with a welt and a raised heel block.
      rig.loft(
        [
          S(-0.1, 0.05, 0.016, 0.016),
          S(-0.05, 0.058, 0.02, 0.02),
          S(0.12, 0.062, 0.012, 0.012),
          S(0.232, 0.04, 0.01, 0.01),
        ],
        12,
        at(foot, lx, 0, 0.0, -HALF_PI),
        style([0.12, 0.09, 0.07]),
      );
    }

    // Sleeve: puffed above the elbow, gathered into an oxblood cuff. Quilted at pass 7.
    const ridge = p7 ? 0.03 : 0;
    rig.loft(
      [
        S(1.12, 0.062, 0.062, 0, { colour: OX.colour, rid: 0 }),
        S(1.17, 0.066, 0.066, 0, { colour: OX.colour, rid: 0 }),
        S(1.185, 0.068, 0.068, 0, { colour: SLEEVE.colour, rid: 0.2 }),
        S(1.22, 0.082, 0.082, 0, { rid: 0.7 }),
        S(1.29, 0.094, 0.092, 0, {}),
        S(1.36, 0.092, 0.092, 0, {}),
        S(1.42, 0.086, 0.09, 0, { rid: 0.6 }),
        S(1.47, 0.072, 0.082, 0, { rid: 0.2 }),
      ],
      16,
      at(uArm, ax, 0, 0),
      SLEEVE,
      { ridges: ridge, ridgeCount: 8, grooves: p7 ? 0.35 : 0 },
    );

    // Vambrace: a steel bracer flaring at the elbow, hugging the wrist.
    rig.loft(
      [
        S(0.96, 0.05, 0.048, 0, {}),
        S(1.02, 0.062, 0.058, 0, {}),
        S(1.09, 0.074, 0.07, 0, {}),
        S(1.145, 0.072, 0.07, 0, {}),
      ],
      14,
      at(fArm, ax + side * 0.03, 0, 0),
      STEEL,
    );
    if (p6) {
      // Brass rim at the elbow end.
      rig.loft(
        [S(1.125, 0.075, 0.072, 0), S(1.148, 0.077, 0.074, 0)],
        14,
        at(fArm, ax + side * 0.03, 0, 0),
        BRASS,
      );
    }

    // Hand: palm and fingers as one tapered mitten; thumb and finger curl at pass 6.
    rig.loft(
      p6
        ? [
            S(0.77, 0.011, 0.008, -0.022),
            S(0.8, 0.02, 0.012, -0.018),
            S(0.84, 0.032, 0.015, -0.012),
            S(0.89, 0.04, 0.018, -0.004),
            S(0.93, 0.043, 0.02, 0),
            S(0.96, 0.036, 0.024, 0),
            S(0.985, 0.03, 0.026, 0),
          ]
        : [
            S(0.78, 0.014, 0.012, -0.01),
            S(0.86, 0.036, 0.018, 0),
            S(0.93, 0.042, 0.02, 0),
            S(0.985, 0.03, 0.026, 0),
          ],
      10,
      at(fArm, ax + side * 0.03, 0, 0),
      SKIN,
      { capBottom: true },
    );
    if (p6) {
      rig.loft(
        [S(0.86, 0.01, 0.011, 0), S(0.89, 0.014, 0.014, 0), S(0.93, 0.013, 0.014, 0)],
        8,
        at(fArm, ax + side * 0.03 - side * 0.04, 0, -0.03),
        SKIN,
        { capBottom: true },
      );
    }
  }

  // Tabard skirt in the hips bone: oxblood, flaring to 0.27 m a side, cream trim at the hem.
  rig.loft(
    [
      S(0.635, 0.272, 0.18, tz, { colour: CREAM.colour }),
      S(0.652, 0.27, 0.178, tz, { colour: CREAM.colour }),
      S(0.665, 0.268, 0.177, tz),
      S(0.72, 0.258, 0.176, tz),
      S(0.8, 0.24, 0.174, tz),
      S(0.88, 0.222, 0.172, tz),
      S(0.96, 0.2, 0.166, tz),
    ],
    24,
    at('hips', 0, 0, 0),
    OX,
  );

  // Coat: cream, hem at 0.845 m flaring to 0.245 m, narrowing to the belt, filling at the chest.
  const quilt = p7 ? { ridges: 0.022, ridgeCount: 14, grooves: 0.4 } : {};
  rig.loft(
    [
      S(0.845, 0.248, 0.18, tz, { colour: CREAM.colour, rid: 0.3 }),
      S(0.9, 0.232, 0.176, tz, { rid: 0.8 }),
      S(0.98, 0.208, 0.168, tz),
      S(1.06, 0.188, 0.163, tz),
      S(1.14, 0.186, 0.16, tz, { rid: 0.9 }),
      S(1.22, 0.194, 0.156, tz),
      S(1.28, 0.204, 0.152, tz),
    ],
    28,
    at('spine', 0, 0, 0),
    CREAM,
    { ...quilt, gradY: [0.84, 1.62] },
  );
  rig.loft(
    [
      S(1.28, 0.204, 0.152, tz),
      S(1.36, 0.21, 0.146, tz),
      S(1.43, 0.206, 0.136, tz, { rid: 0.5 }),
      S(1.49, 0.17, 0.112, tz, { rid: 0.1 }),
      S(1.52, 0.13, 0.095, tz, { rid: 0 }),
    ],
    28,
    at('chest', 0, 0, 0),
    CREAM,
    { ...quilt, gradY: [0.84, 1.62] },
  );
  // Standing collar.
  rig.loft(
    [
      S(1.5, 0.118, 0.1, tz - 0.004, { rid: 0 }),
      S(1.54, 0.126, 0.104, tz - 0.004, { rid: 0 }),
      S(1.585, 0.12, 0.1, tz - 0.004, { rid: 0 }),
      S(1.615, 0.108, 0.09, tz - 0.004, { rid: 0 }),
    ],
    20,
    at('chest', 0, 0, 0),
    CREAM,
    { ridges: p7 ? 0.02 : 0, ridgeCount: 10, grooves: p7 ? 0.3 : 0, gradY: [0.84, 1.62] },
  );
  if (p7) {
    // Belt, buckle and pouch.
    rig.loft(
      [S(1.06, 0.196, 0.172, tz), S(1.1, 0.198, 0.174, tz), S(1.145, 0.194, 0.168, tz)],
      28,
      at('spine', 0, 0, 0),
      LEATHER,
    );
    rig.loft(
      [S(1.075, 0.04, 0.012, 0, {}), S(1.13, 0.04, 0.012, 0, {})],
      4,
      at('spine', 0, 0, tz - 0.187, 0, 0),
      BRASS,
      { pow: 6 },
    );
    rig.loft(
      [
        S(0.94, 0.056, 0.05, 0),
        S(1.0, 0.064, 0.056, 0),
        S(1.08, 0.064, 0.054, 0),
        S(1.145, 0.056, 0.05, 0),
      ],
      12,
      at('spine', 0.2, 0, tz - 0.115),
      LEATHER,
      { pow: 3 },
    );
    rig.loft(
      [S(1.09, 0.062, 0.058, 0), S(1.12, 0.066, 0.06, 0), S(1.14, 0.058, 0.055, 0)],
      12,
      at('spine', 0.2, 0, tz - 0.12),
      style([0.36, 0.23, 0.14]),
      { pow: 3 },
    );
    // Shoulder yoke: two oxblood caps over the shoulders, brass roundels, suspender straps.
    for (const side of [-1, 1]) {
      rig.loft(
        [
          S(0.05, 0.036, 0.1, 0),
          S(0.12, 0.05, 0.128, 0),
          S(0.21, 0.052, 0.124, 0),
          S(0.29, 0.04, 0.106, 0),
          S(0.325, 0.026, 0.08, 0),
        ],
        16,
        at('chest', 0, 1.445, tz, 0, side * HALF_PI * -1),
        OX,
      );
      rig.loft(
        [S(-0.01, 0.034, 0.034, 0), S(0.014, 0.036, 0.036, 0)],
        12,
        at('chest', side * 0.17, 1.465, tz - 0.124, -HALF_PI),
        BRASS,
      );
      const strap: LoftSection[] = [];
      for (let k = 0; k <= 6; k++) {
        const y = 1.1 + k * 0.06;
        const rzY = 0.16 - Math.max(0, y - 1.3) * 0.5;
        strap.push(S(y, 0.019, 0.008, tz - rzY - 0.003));
      }
      rig.loft(strap, 8, at('spine', side * 0.115, 0, 0), LEATHER);
    }
  }
  // Neck.
  rig.loft(
    [S(1.5, 0.05, 0.05, -0.03), S(1.56, 0.048, 0.05, -0.034), S(1.6, 0.048, 0.05, -0.036)],
    10,
    at('head', 0, 0, 0),
    SKIN,
  );

  // Head: a face under a helmet. Dome about 0.2 m wide, brim reaching 4 cm past the brow.
  rig.loft(
    p8
      ? [
          S(1.565, 0.03, 0.04, -0.075),
          S(1.595, 0.055, 0.065, -0.068),
          S(1.63, 0.07, 0.086, -0.056),
          S(1.665, 0.077, 0.095, -0.048),
          S(1.7, 0.078, 0.094, -0.044),
        ]
      : [S(1.57, 0.04, 0.05, -0.06), S(1.62, 0.07, 0.085, -0.05), S(1.69, 0.078, 0.094, -0.044)],
    14,
    at('head', 0, 0, 0),
    SKIN,
    { capBottom: true },
  );
  const helmetColour = team === 'readable' ? TEAM : STEEL;
  rig.loft(
    p8
      ? [
          S(1.672, 0.122, 0.148, -0.052),
          S(1.684, 0.112, 0.128, -0.05),
          S(1.71, 0.106, 0.118, -0.046),
          S(1.75, 0.097, 0.108, -0.044),
          S(1.79, 0.078, 0.088, -0.044),
          S(1.808, 0.064, 0.072, -0.044),
          S(1.82, 0.048, 0.054, -0.044),
          S(1.829, 0.028, 0.032, -0.044),
          S(1.833, 0.01, 0.012, -0.044),
        ]
      : [
          S(1.675, 0.112, 0.13, -0.05),
          S(1.72, 0.105, 0.115, -0.045),
          S(1.76, 0.095, 0.104, -0.044),
          S(1.79, 0.078, 0.088, -0.044),
          S(1.808, 0.064, 0.072, -0.044),
          S(1.82, 0.048, 0.054, -0.044),
          S(1.829, 0.028, 0.032, -0.044),
          S(1.833, 0.01, 0.012, -0.044),
        ],
    16,
    at('head', 0, 0, 0),
    helmetColour,
    { capTop: true },
  );
  // Team band round the dome (a painted band on the sheet, brass-edged).
  rig.loft(
    [S(1.695, 0.111, 0.127, -0.05), S(1.725, 0.109, 0.124, -0.048)],
    16,
    at('head', 0, 0, 0),
    TEAM,
  );
  if (p8) {
    // Cheek guards, brass comb and brim edge.
    for (const side of [-1, 1]) {
      rig.loft(
        [S(1.575, 0.008, 0.032, -0.034), S(1.61, 0.01, 0.046, -0.04), S(1.66, 0.012, 0.06, -0.046)],
        8,
        at('head', side * 0.104, 0, 0),
        STEEL,
      );
    }
    const comb: LoftSection[] = [];
    for (let k = -5; k <= 5; k++) {
      const s = k * 0.018;
      comb.push(S(s, 0.007, 0.011, 1.834 - 5.2 * s * s));
    }
    rig.loft(comb, 6, at('head', 0, 0, -0.044, -HALF_PI), BRASS);
    rig.loft(
      [S(1.668, 0.123, 0.149, -0.052), S(1.678, 0.123, 0.149, -0.052)],
      16,
      at('head', 0, 0, 0),
      BRASS,
    );
    // Nose.
    rig.loft(
      [S(1.605, 0.012, 0.016, -0.118), S(1.63, 0.011, 0.012, -0.124)],
      6,
      at('head', 0, 0, 0),
      SKIN,
    );
  }

  // The sun shield: a 0.58 x 0.95 m slab, 0.13 m deep, 0.115 m behind the back.
  rig.loft(
    [
      S(0.635, 0.272, 0.058, 0.18),
      S(0.65, 0.29, 0.065, 0.18),
      S(1.58, 0.29, 0.065, 0.18),
      S(1.595, 0.272, 0.058, 0.18),
    ],
    24,
    at('shield', 0, 0, 0),
    STEEL,
    { pow: 6, capBottom: true, capTop: true },
  );
  rig.loft(
    [
      S(0.69, 0.226, 0.016, 0.243, { colour: OX.colour }),
      S(0.7, 0.232, 0.018, 0.243, { colour: OX.colour }),
      S(1.54, 0.232, 0.018, 0.243, { colour: OX.colour }),
      S(1.55, 0.226, 0.016, 0.243, { colour: OX.colour }),
    ],
    24,
    at('shield', 0, 0, 0),
    OX,
    { pow: 6, capBottom: true, capTop: true },
  );
  rig.loft(
    [
      S(1.4, 0.226, 0.018, 0.248, { mask: 1 }),
      S(1.41, 0.232, 0.02, 0.248, { mask: 1 }),
      S(1.54, 0.232, 0.02, 0.248, { mask: 1 }),
      S(1.55, 0.226, 0.018, 0.248, { mask: 1 }),
    ],
    24,
    at('shield', 0, 0, 0),
    TEAM,
    { pow: 6, capBottom: true, capTop: true },
  );
  // Brass boss and rays.
  rig.loft(
    [
      S(0, 0.086, 0.086, 0),
      S(0.02, 0.076, 0.076, 0),
      S(0.042, 0.05, 0.05, 0),
      S(0.058, 0.018, 0.018, 0),
    ],
    14,
    at('shield', 0, 1.115, 0.255, HALF_PI),
    BRASS,
    { capTop: true },
  );
  for (let i = 0; i < (p8 ? 4 : 2); i++) {
    rig.box(
      [0.018, 0.42, 0.008],
      at('shield', 0, 1.115, 0.262, 0, (i * Math.PI) / (p8 ? 4 : 2)),
      BRASS,
    );
  }
  if (p8) {
    for (const sy of [-1, 1])
      for (const sx of [-1, 1])
        rig.loft(
          [
            S(-0.055, 0.04, 0.078, 0),
            S(-0.045, 0.045, 0.082, 0),
            S(0.045, 0.045, 0.082, 0),
            S(0.055, 0.04, 0.078, 0),
          ],
          12,
          at('shield', sx * 0.268, 1.115 + sy * 0.465, 0.18),
          BRASS,
          { pow: 4, capBottom: true, capTop: true },
        );
  }
  return rig;
}
