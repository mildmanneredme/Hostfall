import {
  MATERIAL_CLOTH,
  MATERIAL_GLAZE,
  MATERIAL_GLOW,
  MATERIAL_METAL,
  type Placement,
  Rig,
  type Rgb,
  type Style,
} from './kit';
import type { Pivots, Role } from './placeholder';
import type { UnitAsset } from './vat';

/**
 * The three faction soldier recipes (art doc 1.6), four roles each, at two levels of detail.
 * Each is a function of (role, lod) that builds a {@link Rig}; the silhouette reads from above
 * without team colour (Compact upright and plumed, Skein low and curled with a dorsal crest,
 * Kilnborn broad and wedge-shouldered), and the team mask sits where the camera sees most.
 *
 * Colours are authored sRGB. Where the mask is 1 the colour only carries the shading (a grey
 * the shader multiplies by the team colour).
 */
export const FACTIONS = ['compact', 'skein', 'kilnborn'] as const;
export type Faction = (typeof FACTIONS)[number];
export const UNIT_ROLES = ['rifle', 'shield', 'skirmisher', 'crew'] as const;
export type UnitRole = (typeof UNIT_ROLES)[number];
export type Lod = 0 | 1;

const HALF_PI = Math.PI / 2;

function at(role: Role, x: number, y: number, z: number, pitch?: number, roll?: number): Placement {
  return {
    role,
    at: [x, y, z],
    ...(pitch !== undefined ? { pitch } : {}),
    ...(roll ? { roll } : {}),
  };
}

function style(colour: Rgb, rest: Omit<Style, 'colour'> = {}): Style {
  return { colour, ...rest };
}

/** Uniform body scale per faction and role (1 is a 1.8 m human). */
const SCALE: Record<Faction, Record<UnitRole, number>> = {
  compact: { rifle: 1, shield: 1, skirmisher: 0.95, crew: 1.1 },
  skein: { rifle: 1, shield: 1.15, skirmisher: 0.95, crew: 1.25 },
  kilnborn: { rifle: 1.15, shield: 1.3, skirmisher: 1.0, crew: 1.35 },
};

const legRole = (side: number): Role => (side < 0 ? 'legL' : 'legR');
const armRole = (side: number): Role => (side < 0 ? 'armL' : 'armR');

// ---------------------------------------------------------------------------------------------
// Compact: drilled wool and steel. Upright, tall caps, long arms, long weapons.

const COMPACT_PIVOTS: Pivots = {
  torso: [0, 0, 0],
  head: [0, 0, 0],
  legL: [-0.12, 0.86, 0],
  legR: [0.12, 0.86, 0],
  armL: [-0.3, 1.45, 0],
  armR: [0.3, 1.45, 0],
};

const BOOT = style([0.11, 0.09, 0.08]);
const TROUSER = style([0.6, 0.55, 0.43], { top: [0.68, 0.63, 0.5] });
const COAT = style([0.5, 0.5, 0.5], { top: [0.74, 0.74, 0.74], mask: 1 });
const SKIN = style([0.72, 0.54, 0.42]);
const LEATHER = style([0.3, 0.19, 0.11]);
const BUFF = style([0.78, 0.73, 0.6]);
const STEEL = style([0.2, 0.2, 0.23], { top: [0.42, 0.42, 0.46], material: MATERIAL_METAL });
const BRASS = style([0.55, 0.4, 0.14], { top: [0.8, 0.62, 0.2], material: MATERIAL_METAL });
const WOOD = style([0.26, 0.15, 0.08], { top: [0.4, 0.26, 0.14] });
const FELT = style([0.1, 0.1, 0.12]);
const PLUME = style([0.8, 0.8, 0.8], { mask: 1 });

function compact(role: UnitRole, lod: Lod): { rig: Rig; scale: number } {
  const hi = lod === 0;
  const w = { rifle: 1, shield: 1.25, skirmisher: 0.85, crew: 1.15 }[role];
  const scale = SCALE.compact[role];
  const rig = new Rig();
  const seg = hi ? 6 : 5;

  for (const side of [-1, 1]) {
    const lr = legRole(side);
    const x = side * 0.12 * w;
    if (hi) {
      rig.tube(0, 0.22, 0.075 * w, 0.07 * w, 5, at(lr, x, 0, 0), BOOT);
      rig.tube(0.22, 0.88, 0.075 * w, 0.105 * w, 5, at(lr, x, 0, 0), TROUSER);
    } else {
      rig.tube(0, 0.88, 0.078 * w, 0.105 * w, 3, at(lr, x, 0, 0), TROUSER);
    }
    // Long sleeves, hands at the weapon.
    const ar = armRole(side);
    const ax = side * 0.31 * w;
    if (hi) rig.tube(-0.55, 0, 0.045, 0.062, 5, at(ar, ax, 1.45, 0), COAT);
  }

  // Coat: team coloured, flared skirt, narrow waist.
  rig.lathe(
    hi
      ? [
          [0.2, 0.74],
          [0.17, 0.92],
          [0.24, 1.2],
          [0.22, 1.4],
          [0.13, 1.5],
        ]
      : [
          [0.2, 0.74],
          [0.24, 1.18],
          [0.13, 1.5],
        ],
    seg,
    at('torso', 0, 0, 0),
    COAT,
    { sx: w, sz: 0.62 },
  );
  if (hi) {
    // Crossed buff belts and the pack.
    rig.box([0.05, 0.62, 0.02], at('torso', 0, 1.18, -0.16 * 0.62 - 0.02, 0, 0.62), BUFF);
    rig.box([0.05, 0.62, 0.02], at('torso', 0, 1.18, -0.16 * 0.62 - 0.02, 0, -0.62), BUFF);
    rig.box([0.3 * w, 0.3, 0.12], at('torso', 0, 1.17, 0.17), LEATHER, { top: 0.9 });
  }

  // Head and headgear.
  rig.ellipsoid([0.095, 0.11, 0.1], hi ? 5 : 4, hi ? 5 : 3, at('head', 0, 1.6, 0), SKIN);
  switch (role) {
    case 'rifle':
      // Tall shako with a brass plate and a team plume.
      rig.tube(1.64, 1.9, 0.1, 0.118, hi ? 5 : 4, at('head', 0, 0, 0), FELT, { capTop: 0.02 });
      rig.cone(1.9, 0.26, 0.045, 4, at('head', 0, 0, 0), PLUME);
      if (hi) rig.box([0.08, 0.08, 0.02], at('head', 0, 1.78, -0.115), BRASS);
      break;
    case 'shield':
      // Steel helm with a team crest.
      rig.ellipsoid([0.135, 0.13, 0.14], hi ? 6 : 4, hi ? 5 : 3, at('head', 0, 1.68, 0), STEEL);
      rig.box([0.05, 0.14, 0.3], at('head', 0, 1.84, 0), PLUME, { top: 0.6 });
      break;
    case 'skirmisher':
      // Wide brim with a long team plume.
      rig.lathe(
        [
          [0.22, 1.67],
          [0.2, 1.7],
          [0.1, 1.74],
          [0.1, 1.84],
          [0, 1.86],
        ],
        hi ? 6 : 4,
        at('head', 0, 0, 0),
        COAT,
      );
      rig.cone(1.84, 0.3, 0.05, 4, at('head', 0.1, 0, 0, 0, -0.5), PLUME);
      break;
    default:
      // Soft cap in the team colour.
      rig.ellipsoid([0.12, 0.08, 0.125], hi ? 5 : 5, hi ? 4 : 3, at('head', 0, 1.7, 0), COAT);
  }

  // Weapon and kit.
  const rightX = 0.31 * w + 0.03;
  switch (role) {
    case 'rifle':
    case 'skirmisher': {
      const long = role === 'rifle' ? 1.5 : 1.25;
      rig.tube(
        -0.3,
        long - 0.3,
        0.018,
        0.014,
        hi ? 5 : 3,
        at('armR', rightX, 1.0, -0.12, -HALF_PI),
        STEEL,
      );
      if (hi) rig.tube(-0.3, 0.25, 0.036, 0.026, 5, at('armR', rightX, 1.0, -0.12, -HALF_PI), WOOD);
      if (role === 'rifle')
        rig.cone(long - 0.3, 0.32, 0.016, 3, at('armR', rightX, 1.0, -0.12, -HALF_PI), STEEL);
      break;
    }
    case 'shield':
      // Tower shield on the left arm, team painted with a steel rim; short blade on the right.
      rig.box([0.07, 0.95, 0.55], at('armL', -0.42 * w, 1.0, -0.12), COAT, { top: 1.1 });
      if (hi) rig.box([0.09, 0.1, 0.6], at('armL', -0.42 * w, 1.48, -0.12), STEEL);
      rig.tube(-0.1, 0.6, 0.02, 0.012, 4, at('armR', rightX, 1.0, -0.12, -HALF_PI), STEEL);
      if (hi) {
        rig.box([0.22, 0.09, 0.2], at('torso', 0.31 * w, 1.47, 0), STEEL);
        rig.box([0.22, 0.09, 0.2], at('torso', -0.31 * w, 1.47, 0), STEEL);
      }
      break;
    default:
      // Crew: powder keg on the back and a rammer staff.
      rig.tube(-0.2, 0.2, 0.17, 0.17, hi ? 6 : 5, at('torso', 0, 1.1, 0.3, HALF_PI), WOOD);
      if (hi) rig.tube(-0.03, 0.03, 0.175, 0.175, 6, at('torso', 0, 1.1, 0.3, HALF_PI), BRASS);
      rig.tube(-0.5, 0.85, 0.02, 0.02, 4, at('armR', rightX, 1.0, -0.12, -HALF_PI), WOOD);
      if (hi)
        rig.ellipsoid([0.045, 0.045, 0.06], 5, 3, at('armR', rightX, 1.0, -0.12 - 0.85), BRASS);
  }
  return { rig, scale };
}

// ---------------------------------------------------------------------------------------------
// Skein: wet chitin, low and asymmetric. Team colour runs along the dorsal crest and in the
// glowing nodes; the glaze class gives the shell its wet sheen.

const SKEIN_PIVOTS: Pivots = {
  torso: [0, 0, 0],
  head: [0, 0, 0],
  legL: [-0.2, 0.52, 0.18],
  legR: [0.2, 0.52, 0.18],
  armL: [-0.28, 0.72, -0.25],
  armR: [0.28, 0.72, -0.25],
};

const SHELL = style([0.05, 0.13, 0.14], { top: [0.1, 0.24, 0.26], material: MATERIAL_GLAZE });
const CREST = style([0.42, 0.42, 0.42], {
  top: [0.72, 0.72, 0.72],
  mask: 'up',
  material: MATERIAL_GLAZE,
});
const FLESH = style([0.16, 0.1, 0.12], { top: [0.28, 0.16, 0.2] });
const NODE = style([0.9, 0.9, 0.9], { mask: 1, material: MATERIAL_GLOW });
const CLAW = style([0.5, 0.45, 0.35], { top: [0.82, 0.78, 0.65], material: MATERIAL_METAL });

function skein(role: UnitRole, lod: Lod): { rig: Rig; scale: number } {
  const hi = lod === 0;
  const scale = SCALE.skein[role];
  const long = { rifle: 1, shield: 0.9, skirmisher: 1.2, crew: 0.95 }[role];
  const fat = { rifle: 1, shield: 1.25, skirmisher: 0.8, crew: 1.45 }[role];
  const rig = new Rig();
  const seg = hi ? 6 : 5;
  const rings = hi ? 5 : 4;

  // Thorax and abdomen slung low, then the carapace and crest on top.
  rig.ellipsoid([0.3 * fat, 0.3, 0.46 * long], seg, rings, at('torso', 0, 0.62, 0.12), SHELL, {
    bulge: hi ? 0.06 : 0,
    seed: 3,
  });
  rig.ellipsoid(
    [0.29 * fat, 0.2, 0.5 * long],
    seg,
    hi ? 5 : 3,
    at('torso', 0, 0.74, 0.1, -0.12),
    // The reduced mesh has too few rings for the sky-facing ramp, so its plate is solid.
    hi ? CREST : { ...CREST, mask: 1 },
  );
  if (hi) {
    rig.ellipsoid([0.2 * fat, 0.2, 0.3], 6, 4, at('torso', 0, 0.58, 0.62 * long), SHELL, {
      bulge: 0.08,
      seed: 9,
    });
  }
  // Dorsal spines, tilted back, team coloured.
  const spines = hi ? 3 : 0;
  for (let i = 0; i < spines; i++) {
    const z = -0.2 + i * 0.3 * long;
    rig.cone(0.9, 0.3 - i * 0.04, 0.05, 4, at('torso', 0, 0, z, 0.55), CREST);
  }
  // Glowing nodes in the team colour along the flanks and back.
  const nodes = hi ? 2 : 0;
  for (let i = 0; i < nodes; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = 0.05 + Math.floor(i / 2) * 0.3 * long;
    rig.ellipsoid([0.06, 0.06, 0.06], 4, 3, at('torso', side * 0.22 * fat, 0.92, z), NODE);
  }
  if (role === 'crew' || role === 'rifle') {
    // Sac on the back: spitter gland or hauler bloat.
    const r = role === 'crew' ? 0.34 : 0.2;
    rig.ellipsoid([r, r * 0.9, r * 1.1], hi ? 5 : 4, hi ? 5 : 3, at('torso', 0, 0.98, 0.3), NODE, {
      bulge: hi ? 0.1 : 0,
      seed: 5,
    });
  }
  if (role === 'shield' && hi) {
    // Flank plates.
    for (const side of [-1, 1]) {
      rig.box(
        [0.06, 0.38, 0.7 * long],
        at('torso', side * 0.34 * fat, 0.66, 0.1, 0, side * 0.2),
        CREST,
        {
          top: 0.8,
        },
      );
    }
  }

  // Head: a low wedge with feelers and dark eyes.
  rig.ellipsoid(
    [0.13, 0.11, 0.2],
    hi ? 5 : 4,
    hi ? 4 : 3,
    at('head', 0, 0.74, -0.56 * long),
    SHELL,
  );
  if (hi) {
    for (const side of [-1, 1]) {
      rig.tube(
        0,
        0.5,
        0.012,
        0.004,
        3,
        at('head', side * 0.06, 0.8, -0.68 * long, -1.2, side * 0.5),
        FLESH,
      );
    }
    rig.ellipsoid([0.1, 0.04, 0.05], 5, 3, at('head', 0, 0.78, -0.72 * long), NODE);
  }

  // Hind legs: a folded thigh and a shin, ending in a point.
  for (const side of [-1, 1]) {
    const lr = legRole(side);
    const x = side * 0.22 * fat;
    rig.tube(-0.28, 0, 0.05, 0.075, hi ? 5 : 3, at(lr, x, 0.55, 0.18, 0.7), FLESH);
    if (hi) rig.tube(-0.34, 0, 0.018, 0.05, 5, at(lr, x, 0.3, 0.02, -0.6), FLESH);
    if (hi) rig.cone(0, 0.1, 0.02, 3, at(lr, x, 0, -0.18), CLAW);
  }
  // Fore claws: thick limbs ending in scythes; the right one carries the attack.
  for (const side of [-1, 1]) {
    const ar = armRole(side);
    const x = side * 0.3 * fat;
    const reach = role === 'skirmisher' ? 0.7 : 0.45;
    rig.tube(-reach, 0, 0.03, 0.06, hi ? 5 : 3, at(ar, x, 0.72, -0.25, -HALF_PI * 0.7), FLESH);
    rig.cone(
      0,
      role === 'skirmisher' ? 0.55 : 0.32,
      0.03,
      hi ? 4 : 3,
      at(ar, x, 0.72 - reach * 0.7, -0.25 - reach * 0.7, -HALF_PI * 1.2),
      CLAW,
    );
  }
  return { rig, scale };
}

// ---------------------------------------------------------------------------------------------
// Kilnborn: fired clay and brass. Big faceted wedge torsos on thick legs, tiny heads,
// oversized fists, team-coloured clearcoat glaze with a pale rim, a furnace glow in the chest.

const KILN_PIVOTS: Pivots = {
  torso: [0, 0, 0],
  head: [0, 0, 0],
  legL: [-0.2, 0.8, 0],
  legR: [0.2, 0.8, 0],
  armL: [-0.45, 1.5, 0],
  armR: [0.45, 1.5, 0],
};

const GLAZE = style([0.5, 0.5, 0.5], {
  top: [0.82, 0.82, 0.82],
  mask: 1,
  material: MATERIAL_GLAZE,
});
const CLAY = style([0.34, 0.19, 0.12], { top: [0.5, 0.3, 0.2] });
const CLAY_DARK = style([0.18, 0.1, 0.07]);
const RIM = style([0.8, 0.7, 0.55], { material: MATERIAL_GLAZE });
const FURNACE = style([1, 0.5, 0.12], { material: MATERIAL_GLOW });
const BRONZE = style([0.5, 0.36, 0.14], { top: [0.78, 0.6, 0.22], material: MATERIAL_METAL });

function kilnborn(role: UnitRole, lod: Lod): { rig: Rig; scale: number } {
  const hi = lod === 0;
  const scale = SCALE.kilnborn[role];
  const w = { rifle: 1, shield: 1.25, skirmisher: 0.82, crew: 1.15 }[role];
  const rig = new Rig();

  for (const side of [-1, 1]) {
    const lr = legRole(side);
    const x = side * 0.2 * w;
    rig.tube(0.1, 0.85, 0.15 * w, 0.18 * w, hi ? 5 : 3, at(lr, x, 0, 0), CLAY);
    if (hi) rig.box([0.3 * w, 0.14, 0.44], at(lr, x, 0.07, -0.06), CLAY_DARK, { top: 0.85 });
    // Arms: thick limbs with oversized fists.
    const ar = armRole(side);
    const ax = side * 0.46 * w;
    rig.tube(-0.62, 0, 0.1, 0.13, hi ? 5 : 3, at(ar, ax, 1.5, 0), CLAY);
    if (hi) rig.ellipsoid([0.15, 0.17, 0.16], 6, 4, at(ar, ax, 0.78, 0), CLAY);
  }

  // The torso: a glazed wedge, broad at the shoulders, a pale rim on its top edge.
  rig.box([0.78 * w, 0.8, 0.55], at('torso', 0, 1.2, 0), GLAZE, {
    top: 1.35,
    topDepth: 1.1,
    lean: -0.04,
  });
  if (hi) rig.box([1.0 * w, 0.06, 0.07], at('torso', 0, 1.6, -0.32), RIM);
  // Shoulder slabs, glazed too.
  if (hi) {
    for (const side of [-1, 1]) {
      rig.box([0.3 * w, 0.2, 0.42], at('torso', side * 0.5 * w, 1.58, 0), GLAZE, { top: 0.7 });
    }
  }
  // Furnace core in the chest, a fired-clay belt.
  rig.box([0.22, 0.2, 0.06], at('torso', 0, 1.25, -0.3), FURNACE);
  if (hi) rig.tube(0.74, 0.88, 0.27 * w, 0.3 * w, 5, at('torso', 0, 0, 0), BRONZE, { sz: 0.9 });

  // Tiny head with a glowing slit.
  rig.ellipsoid([0.1, 0.1, 0.11], hi ? 5 : 4, hi ? 4 : 3, at('head', 0, 1.76, -0.04), CLAY_DARK);
  if (hi) rig.box([0.12, 0.025, 0.02], at('head', 0, 1.78, -0.15), FURNACE);

  switch (role) {
    case 'rifle':
      // Cannon fist: a brass barrel through the right fist.
      rig.tube(-0.2, 0.9, 0.06, 0.05, hi ? 5 : 4, at('armR', 0.46 * w, 0.78, 0, -HALF_PI), BRONZE);
      if (hi) rig.tube(0.75, 0.95, 0.08, 0.08, 5, at('armR', 0.46 * w, 0.78, 0, -HALF_PI), BRONZE);
      break;
    case 'shield':
      // A slab of glazed clay on the left arm.
      rig.box([0.14, 1.05, 0.75], at('armL', -0.66 * w, 1.0, -0.2), GLAZE, { top: 0.9 });
      if (hi) rig.box([0.17, 1.12, 0.12], at('armL', -0.66 * w, 1.0, -0.62), BRONZE);
      break;
    case 'skirmisher':
      // Two blades of fired clay.
      for (const side of [-1, 1]) {
        rig.tube(
          -0.1,
          0.8,
          0.04,
          0.012,
          4,
          at(armRole(side), side * 0.46 * w, 0.78, 0, -HALF_PI),
          RIM,
        );
      }
      break;
    default:
      // Crew: a kiln on the back, chimney and all, glowing at the mouth.
      rig.box([0.62 * w, 0.7, 0.45], at('torso', 0, 1.35, 0.42), CLAY, { top: 0.8 });
      if (hi) rig.tube(0, 0.45, 0.1, 0.07, 5, at('torso', 0.15, 1.7, 0.45), CLAY_DARK);
      if (hi) rig.box([0.3, 0.22, 0.06], at('torso', 0, 1.25, 0.66), FURNACE);
      if (hi) rig.box([0.66 * w, 0.06, 0.5], at('torso', 0, 1.72, 0.42), GLAZE);
  }
  return { rig, scale };
}

// ---------------------------------------------------------------------------------------------

const BUILDERS: Record<Faction, (role: UnitRole, lod: Lod) => { rig: Rig; scale: number }> = {
  compact,
  skein,
  kilnborn,
};

const PIVOT_SETS: Record<Faction, Pivots> = {
  compact: COMPACT_PIVOTS,
  skein: SKEIN_PIVOTS,
  kilnborn: KILN_PIVOTS,
};

/** Builds one faction soldier: the rest mesh with colour, mask and class per vertex, plus clips. */
export function buildFactionUnit(faction: Faction, role: UnitRole, lod: Lod): UnitAsset {
  const { rig, scale } = BUILDERS[faction](role, lod);
  return rig.bake(scale, PIVOT_SETS[faction]);
}

export { MATERIAL_CLOTH };

/**
 * Shadow proxy: a few dozen triangles on the same rig and clips, for the sun shadow pass at
 * L1 distances, where the shadow's shape is a body, a head and legs and nothing finer. Colours
 * are unused (the proxy is only ever drawn into the depth map) so they stay at defaults.
 */
export function buildShadowProxy(faction: Faction, role: UnitRole): UnitAsset {
  const rig = new Rig();
  const flat = style([0.5, 0.5, 0.5]);
  switch (faction) {
    case 'compact': {
      const w = { rifle: 1, shield: 1.25, skirmisher: 0.85, crew: 1.15 }[role];
      for (const side of [-1, 1]) {
        rig.tube(0, 0.88, 0.085 * w, 0.11 * w, 3, at(legRole(side), side * 0.12 * w, 0, 0), flat);
      }
      rig.lathe(
        [
          [0.2, 0.74],
          [0.24, 1.2],
          [0.13, 1.5],
        ],
        4,
        at('torso', 0, 0, 0),
        flat,
        { sx: w, sz: 0.62 },
      );
      rig.tube(1.55, 1.9, 0.1, 0.1, 3, at('head', 0, 0, 0), flat);
      break;
    }
    case 'skein': {
      const fat = { rifle: 1, shield: 1.25, skirmisher: 0.8, crew: 1.45 }[role];
      const long = { rifle: 1, shield: 0.9, skirmisher: 1.2, crew: 0.95 }[role];
      rig.ellipsoid([0.3 * fat, 0.3, 0.5 * long], 4, 3, at('torso', 0, 0.68, 0.12), flat);
      rig.ellipsoid([0.13, 0.11, 0.2], 3, 3, at('head', 0, 0.74, -0.56 * long), flat);
      for (const side of [-1, 1]) {
        rig.tube(0, 0.55, 0.05, 0.08, 3, at(legRole(side), side * 0.22 * fat, 0, 0.1), flat);
      }
      break;
    }
    default: {
      const w = { rifle: 1, shield: 1.25, skirmisher: 0.82, crew: 1.15 }[role];
      for (const side of [-1, 1]) {
        rig.tube(0, 0.85, 0.15 * w, 0.18 * w, 3, at(legRole(side), side * 0.2 * w, 0, 0), flat);
      }
      rig.box([0.78 * w, 0.8, 0.55], at('torso', 0, 1.2, 0), flat, { top: 1.35 });
      rig.tube(1.7, 1.86, 0.1, 0.1, 3, at('head', 0, 0, 0), flat);
    }
  }
  return rig.bake(SCALE[faction][role], PIVOT_SETS[faction]);
}
