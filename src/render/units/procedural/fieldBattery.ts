import { Rig, type Rgb, type Style } from '../kit';
import type { Pivots } from '../placeholder';
import { MATERIAL_CLOTH, MATERIAL_METAL, type UnitAsset } from '../vat';

/**
 * Halden Field Battery, modelled with the game's own procedural kit (it is a gun, which the 3D Builds tool will not model), to
 * match `docs/art/faction-turnarounds/halden-field-battery.png`. A static prop for the unit lab: one rigid piece, no clips that
 * move it, so every part sits on the `torso` role. Facing is -z (the muzzle), +x right, wheels on the ground at y = 0.
 */
const IRON: Rgb = [0.2, 0.2, 0.24];
const STUD: Rgb = [0.55, 0.55, 0.58];
const WOOD: Rgb = [0.42, 0.28, 0.16];
const RIM_WOOD: Rgb = [0.6, 0.42, 0.24];
const PALE: Rgb = [0.78, 0.7, 0.53];
const TEAL: Rgb = [0.17, 0.35, 0.35];
const MAROON: Rgb = [0.48, 0.16, 0.18];
const metal = (colour: Rgb): Style => ({ colour, material: MATERIAL_METAL, mask: 0 });
const cloth = (colour: Rgb, mask = 0): Style => ({ colour, material: MATERIAL_CLOTH, mask });

const PIVOTS: Pivots = {
  torso: [0, 0, 0],
  head: [0, 0, 0],
  legL: [0, 0, 0],
  legR: [0, 0, 0],
  armL: [0, 0, 0],
  armR: [0, 0, 0],
};
const HALF_PI = Math.PI / 2;
const R = 0.55; // wheel radius, so the axle is at y = R

export function buildFieldBattery(): UnitAsset {
  const rig = new Rig();
  const at = (x: number, y: number, z: number, pitch = 0, roll = 0) => ({
    role: 'torso' as const,
    at: [x, y, z] as const,
    ...(pitch ? { pitch } : {}),
    ...(roll ? { roll } : {}),
  });
  for (const side of [-1, 1]) {
    const x = side * 0.72;
    // iron tyre: a lathe about y, laid on its side with a quarter turn
    rig.lathe(
      [
        [R - 0.1, -0.08],
        [R, -0.08],
        [R, 0.08],
        [R - 0.1, 0.08],
      ],
      10,
      at(x, R, 0, 0, HALF_PI),
      metal(IRON),
    );
    // the lighter wooden felloe, a flat ring just inside the tyre on the outer face
    rig.lathe(
      [
        [R - 0.09, 0],
        [R - 0.2, 0],
      ],
      10,
      at(x + side * 0.07, R, 0, 0, HALF_PI),
      metal(RIM_WOOD),
    );
    // hub and twelve spokes (six boxes that each cross the hub)
    rig.tube(-0.17, 0.17, 0.11, 0.11, 5, at(x, R, 0, 0, HALF_PI), metal(IRON));
    for (let k = 0; k < 5; k++) {
      rig.box([0.07, 2 * (R - 0.14), 0.05], at(x, R, 0, (k * Math.PI) / 5), metal(WOOD));
    }
    // rim bolts: four iron studs standing proud of the tyre
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + 0.4;
      const r = R - 0.05;
      rig.box(
        [0.05, 0.06, 0.06],
        at(x + side * 0.085, R + r * Math.cos(a), r * Math.sin(a), a),
        metal(STUD),
      );
    }
    // cheek plate and axle cap
    rig.box([0.1, 0.52, 0.9], at(side * 0.3, 0.62, 0.05), metal(IRON));
    // trail beam with its teal strap and the lunette at the end
    rig.box([0.13, 0.13, 1.45], at(side * 0.09, 0.5, 1.05), cloth(PALE));
    rig.box([0.15, 0.16, 0.08], at(side * 0.09, 0.5, 1.2), cloth(TEAL));
  }
  rig.tube(-0.8, 0.8, 0.05, 0.05, 3, at(0, R, 0, 0, HALF_PI), metal(IRON));
  for (const [dy, dz, h, d] of [
    [0.1, 0, 0.04, 0.2],
    [-0.1, 0, 0.04, 0.2],
    [0, 0.1, 0.2, 0.04],
    [0, -0.1, 0.2, 0.04],
  ] as const) {
    rig.box([0.06, h, d], at(0, 0.5 + dy, 1.86 + dz), metal(IRON));
  }
  // carriage bed: three pale planks across, teal bands at the ends, the maroon banner in front
  for (const [y, z] of [
    [0.4, -0.12],
    [0.58, -0.12],
  ] as const) {
    rig.box([0.66, 0.1, 0.4], at(0, y, z), cloth(PALE));
  }
  for (const side of [-1, 1]) rig.box([0.07, 0.36, 0.44], at(side * 0.3, 0.5, -0.12), cloth(TEAL));
  rig.box([0.4, 0.34, 0.03], at(0, 0.5, -0.35), cloth(MAROON));
  rig.box([0.24, 0.16, 0.03], at(0, 0.27, -0.35), cloth(MAROON));
  // the barrel: breech at z = +0.6, muzzle at z = -0.85, laid along -z with a quarter turn about x
  rig.lathe(
    [
      [0.0, 0.0],
      [0.14, 0.02],
      [0.22, 0.16],
      [0.25, 0.45],
      [0.23, 0.95],
      [0.2, 1.22],
      [0.27, 1.3],
      [0.28, 1.46],
      [0.16, 1.46],
    ],
    8,
    at(0, 1.08, 0.6, -HALF_PI),
    metal(IRON),
    { ridges: 0.02, ridgeCount: 6 },
  );
  rig.box([0.12, 0.5, 0.5], at(-0.17, 0.92, 0.1), metal(IRON));
  rig.box([0.12, 0.5, 0.5], at(0.17, 0.92, 0.1), metal(IRON));
  // the rolled canvas cover lying over the breech
  rig.box([0.34, 0.12, 0.62], at(0, 1.36, 0.22), cloth(PALE));
  for (const side of [-1, 1]) {
    rig.box([0.14, 0.12, 0.62], at(side * 0.25, 1.24, 0.22, 0, -side * 0.9), cloth(PALE));
  }
  for (const z of [0.05, 0.4]) {
    rig.box([0.56, 0.05, 0.05], at(0, 1.3, z), cloth(WOOD));
  }
  return rig.bake(1, PIVOTS);
}
