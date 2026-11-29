import {
  type LoftSection,
  MATERIAL_METAL,
  type Placement,
  type Rgb,
  Rig,
  type Style,
} from '../kit';
import { DETAIL_LEATHER, DETAIL_QUILT, DETAIL_STEEL, DETAIL_WOOL } from '../detail';
import type { TeamStyle, WardenBone } from './warden';

/**
 * The game-budget Warden L0 (revision 9): the lofted recipe of `wardenOrganic.ts` rebuilt at 800
 * triangles or fewer, with detail UVs. The quilting, weave, grain and metal wear that the high
 * model (revisions 5 to 8) builds from geometry come from the detail atlas instead
 * (`../detail.ts`, docs/decisions.md 2026-11-29). Shapes follow the same traced cross-sections,
 * with fewer rings and ring vertices.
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

const S = (
  y: number,
  rx: number,
  rz: number,
  cz = 0,
  extra: Partial<LoftSection> = {},
): LoftSection => ({ y, rx, rz, cz, ...extra });

/** Detail mapping: atlas layer, tiles round the part, tiles per metre along it. */
const D = (layer: number, repeatU: number, repeatV: number) => ({ layer, repeatU, repeatV });

export function buildRigLow(team: TeamStyle): Rig<WardenBone> {
  const OX = team === 'readable' ? TEAM : OXBLOOD;
  const SLEEVE = team === 'readable' ? TEAM : CREAM;
  const rig = new Rig<WardenBone>();
  const tz = -0.02;

  for (const side of [-1, 1]) {
    const sd = side < 0 ? 'L' : 'R';
    const thigh = `thigh${sd}` as WardenBone;
    const shin = `shin${sd}` as WardenBone;
    const foot = `foot${sd}` as WardenBone;
    const uArm = `uArm${sd}` as WardenBone;
    const fArm = `fArm${sd}` as WardenBone;
    const lx = side * 0.11;
    const ax = side * 0.27;

    // Trousers.
    rig.loft(
      [S(0.5, 0.09, 0.092, 0.012), S(0.68, 0.13, 0.12, 0.004), S(0.98, 0.115, 0.108)],
      6,
      at(thigh, lx, 0, 0),
      TROUSER,
      { detail: D(DETAIL_WOOL, 3, 4) },
    );
    // Greave with the knee cop built in: tapered shin, domed flare at the top.
    rig.loft(
      [
        S(0.1, 0.058, 0.062, 0.006),
        S(0.36, 0.086, 0.088, 0.008),
        S(0.48, 0.106, 0.106, -0.016),
        S(0.56, 0.072, 0.058, -0.044),
      ],
      8,
      at(shin, lx, 0, 0),
      STEEL,
      { detail: D(DETAIL_STEEL, 2, 3) },
    );
    // Boot: a foot loft heel to toe, leather grain.
    rig.loft(
      [
        S(-0.095, 0.042, 0.05, 0.05),
        S(-0.02, 0.054, 0.07, 0.07),
        S(0.12, 0.056, 0.04, 0.04),
        S(0.238, 0.03, 0.02, 0.02),
      ],
      6,
      at(foot, lx, 0, 0, -HALF_PI),
      BOOT,
      { capTop: true, detail: D(DETAIL_LEATHER, 2, 4) },
    );
    // Sleeve, quilted by texture, with the oxblood cuff in the first ring.
    rig.loft(
      [
        S(1.12, 0.062, 0.062, 0, { colour: OX.colour }),
        S(1.19, 0.08, 0.08, 0, { colour: SLEEVE.colour }),
        S(1.32, 0.094, 0.092),
        S(1.47, 0.072, 0.082),
      ],
      6,
      at(uArm, ax, 0, 0),
      SLEEVE,
      { detail: D(DETAIL_QUILT, 8, 5) },
    );
    // Vambrace.
    rig.loft(
      [S(0.96, 0.05, 0.048), S(1.06, 0.07, 0.066), S(1.145, 0.072, 0.07)],
      6,
      at(fArm, ax + side * 0.03, 0, 0),
      STEEL,
      { detail: D(DETAIL_STEEL, 2, 4) },
    );
    // Hand: one tapered mitten.
    rig.loft(
      [S(0.77, 0.011, 0.008, -0.022), S(0.89, 0.04, 0.018, -0.004), S(0.985, 0.03, 0.026)],
      5,
      at(fArm, ax + side * 0.03, 0, 0),
      SKIN,
      { capBottom: true },
    );
  }

  // Skirt.
  rig.loft(
    [
      S(0.635, 0.272, 0.18, tz, { colour: CREAM.colour }),
      S(0.655, 0.27, 0.178, tz),
      S(0.96, 0.17, 0.14, tz),
    ],
    10,
    at('hips', 0, 0, 0),
    OX,
    { detail: D(DETAIL_WOOL, 4, 4) },
  );
  // Coat: one loft from the hem to the collar (the bones meet at 1.28).
  const coat = [
    S(0.845, 0.248, 0.18, tz, { colour: CREAM.colour }),
    S(0.98, 0.208, 0.168, tz),
    S(1.14, 0.186, 0.16, tz),
    S(1.28, 0.204, 0.152, tz),
  ];
  rig.loft(coat, 9, at('spine', 0, 0, 0), CREAM, {
    gradY: [0.84, 1.62],
    detail: D(DETAIL_QUILT, 14, 5),
  });
  rig.loft(
    [
      S(1.28, 0.204, 0.152, tz),
      S(1.43, 0.206, 0.136, tz),
      S(1.5, 0.12, 0.1, tz - 0.004),
      S(1.61, 0.108, 0.09, tz - 0.004),
    ],
    9,
    at('chest', 0, 0, 0),
    CREAM,
    { gradY: [0.84, 1.62], detail: D(DETAIL_QUILT, 14, 5) },
  );
  // Belt and pouch.
  rig.loft(
    [S(1.06, 0.196, 0.172, tz), S(1.145, 0.194, 0.168, tz)],
    10,
    at('spine', 0, 0, 0),
    LEATHER,
    { detail: D(DETAIL_LEATHER, 4, 4) },
  );
  rig.box([0.12, 0.2, 0.1], at('spine', 0.2, 1.04, tz - 0.115), LEATHER);
  // Shoulder yoke.
  for (const side of [-1, 1])
    rig.box([0.19, 0.1, 0.3], at('chest', side * 0.17, 1.445, tz), OX, { top: 0.8 });

  // Head and helmet.
  rig.loft(
    [S(1.57, 0.04, 0.05, -0.06), S(1.62, 0.07, 0.085, -0.05), S(1.7, 0.078, 0.094, -0.044)],
    8,
    at('head', 0, 0, 0),
    SKIN,
    { capBottom: true },
  );
  rig.loft(
    [
      S(1.672, 0.118, 0.14, -0.05),
      S(1.72, 0.105, 0.115, -0.045),
      S(1.79, 0.078, 0.088, -0.044),
      S(1.833, 0.012, 0.014, -0.044),
    ],
    8,
    at('head', 0, 0, 0),
    team === 'readable' ? TEAM : STEEL,
    { capTop: true, detail: D(DETAIL_STEEL, 2, 3) },
  );
  rig.loft(
    [S(1.695, 0.111, 0.127, -0.05), S(1.725, 0.109, 0.124, -0.048)],
    8,
    at('head', 0, 0, 0),
    TEAM,
  );

  // Shield: frame, face panel and team band as boxes, a boss and two rays.
  rig.box([0.58, 0.95, 0.13], at('shield', 0, 1.115, 0.18), STEEL);
  rig.box([0.46, 0.83, 0.03], at('shield', 0, 1.115, 0.243), OX);
  rig.box([0.46, 0.12, 0.034], at('shield', 0, 1.465, 0.243), TEAM);
  rig.cone(0, 0.058, 0.086, 6, at('shield', 0, 1.115, 0.255, HALF_PI), BRASS);
  for (let i = 0; i < 2; i++)
    rig.box([0.018, 0.4, 0.008], at('shield', 0, 1.115, 0.262, 0, (i * Math.PI) / 2), BRASS);
  return rig;
}
