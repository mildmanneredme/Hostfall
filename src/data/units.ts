/**
 * Unit and weapon data (docs/03 section 7). Constant, typed, validated by `validateUnitDefs`
 * (`units.test.ts`), so a balance change is a data-only PR.
 *
 * Lengths are fixed point (1/256 m), speeds are fixed point per second, times are sim ticks
 * (10 per second). Damage is whole hit points per attack.
 */

export type ArmourClass = 'light' | 'plated' | 'massive';
export type DamageType = 'pierce' | 'crush' | 'burn';
export type WeaponKind = 'melee' | 'ranged' | 'artillery';
export type FormationName = 'line' | 'column' | 'wedge' | 'blob' | 'ring';

export interface WeaponDef {
  kind: WeaponKind;
  /** Hit points of damage per attack per soldier in contact. */
  damage: number;
  type: DamageType;
  /** Ticks between attacks. */
  cooldownTicks: number;
  /** Reach in fixed point. Melee reach is short; ranged and artillery reach is the firing range. */
  range: number;
  /** Artillery only: smallest range it can fire at, and the shell's blast radius, both fixed point. */
  minRange?: number;
  radius?: number;
  /** Artillery only: ticks from firing to landing, and ticks to deploy before the first shot. */
  flightTicks?: number;
  deployTicks?: number;
}

export interface UnitDef {
  /** `faction.name`, unique. */
  id: string;
  faction: string;
  squadSize: number;
  commandPoints: number;
  /** Flux paid when it is queued for production (0 for units that are never produced). */
  cost: number;
  /** Ticks a structure spends producing it. */
  buildTicks: number;
  /** Ids of the structures that produce it. */
  builtAt: readonly string[];
  /** Hit points per soldier. */
  hp: number;
  armour: ArmourClass;
  /** Soldier radius, fixed point. */
  radius: number;
  /** Fixed point per second. */
  speed: number;
  weapon: WeaponDef;
  /** Vision radius in whole metres. */
  vision: number;
  formations: readonly FormationName[];
  abilities: readonly string[];
  /** Never fires or chases (banner bearers, wagons); it can still be hit. */
  unarmed?: boolean;
  /** Attaches to a squad as its banner: morale aura, and the squad rallies in place (combat/morale.ts). */
  officer?: boolean;
  /** Carries Flux from convoyed structures to an anchor on its own (see economy/convoy.ts). */
  convoy?: boolean;
  /**
   * `slot` is the unit type id the snapshot carries for this unit's soldiers (the renderer's
   * `faction * 4 + role`); when absent the unit's index in the match's unit list is used.
   */
  render: { mesh: string; slot?: number; anims: readonly string[] };
}

const M = 256;

/** Four neutral units for the combat tests. They are not any faction's final roster. */
export const TEST_UNITS: readonly UnitDef[] = [
  {
    id: 'test.guard',
    faction: 'test',
    squadSize: 20,
    commandPoints: 20,
    cost: 0,
    buildTicks: 100,
    builtAt: [],
    hp: 90,
    armour: 'plated',
    radius: 102,
    speed: 640,
    weapon: { kind: 'melee', damage: 12, type: 'crush', cooldownTicks: 10, range: 384 },
    vision: 12,
    formations: ['line', 'column', 'blob'],
    abilities: [],
    render: { mesh: 'guard', anims: ['idle', 'walk', 'attack', 'die'] },
  },
  {
    id: 'test.rifles',
    faction: 'test',
    squadSize: 16,
    commandPoints: 16,
    cost: 0,
    buildTicks: 100,
    builtAt: [],
    hp: 60,
    armour: 'light',
    radius: 90,
    speed: 704,
    weapon: { kind: 'ranged', damage: 9, type: 'pierce', cooldownTicks: 12, range: 20 * M },
    vision: 16,
    formations: ['line', 'column', 'wedge', 'blob'],
    abilities: [],
    render: { mesh: 'rifles', anims: ['idle', 'walk', 'attack', 'die'] },
  },
  {
    id: 'test.mortar',
    faction: 'test',
    squadSize: 6,
    commandPoints: 18,
    cost: 0,
    buildTicks: 100,
    builtAt: [],
    hp: 50,
    armour: 'light',
    radius: 96,
    speed: 448,
    weapon: {
      kind: 'artillery',
      damage: 60,
      type: 'crush',
      cooldownTicks: 40,
      range: 40 * M,
      minRange: 12 * M,
      radius: 3 * M,
      flightTicks: 15,
      deployTicks: 20,
    },
    vision: 14,
    formations: ['line', 'blob'],
    abilities: [],
    render: { mesh: 'mortar', anims: ['idle', 'walk', 'attack', 'die'] },
  },
  {
    id: 'test.bulwark',
    faction: 'test',
    squadSize: 4,
    commandPoints: 30,
    cost: 0,
    buildTicks: 100,
    builtAt: [],
    hp: 400,
    armour: 'massive',
    radius: 170,
    speed: 512,
    weapon: { kind: 'melee', damage: 40, type: 'crush', cooldownTicks: 20, range: 512 },
    vision: 12,
    formations: ['line', 'blob', 'ring'],
    abilities: [],
    render: { mesh: 'bulwark', anims: ['idle', 'walk', 'attack', 'die'] },
  },
];

const ARMOURS: readonly string[] = ['light', 'plated', 'massive'];
const DAMAGE_TYPES: readonly string[] = ['pierce', 'crush', 'burn'];
const WEAPON_KINDS: readonly string[] = ['melee', 'ranged', 'artillery'];
const FORMATIONS: readonly string[] = ['line', 'column', 'wedge', 'blob', 'ring'];

/** Squads hold 1 to 60 soldiers (docs/01 section 4). */
export const MAX_SQUAD_SIZE = 60;

/**
 * Returns one message per problem, each naming the unit and field, or an empty list when the
 * data is valid. `known` lists ability ids that resolve; pass `null` to skip that check.
 */
export function validateUnitDefs(
  defs: readonly UnitDef[],
  knownAbilities: ReadonlySet<string> | null = null,
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const int = (u: UnitDef, field: string, v: number, lo: number, hi: number): void => {
    if (!Number.isInteger(v) || v < lo || v > hi)
      errors.push(`${u.id}: ${field} must be an integer in ${lo}..${hi}, got ${v}`);
  };
  for (const u of defs) {
    if (!/^[a-z]+\.[a-z0-9]+$/.test(u.id)) errors.push(`${u.id}: id must look like faction.name`);
    else if (u.id.split('.')[0] !== u.faction)
      errors.push(`${u.id}: id prefix must equal faction "${u.faction}"`);
    if (seen.has(u.id)) errors.push(`${u.id}: duplicate id`);
    seen.add(u.id);
    int(u, 'squadSize', u.squadSize, 1, MAX_SQUAD_SIZE);
    int(u, 'commandPoints', u.commandPoints, 1, 255);
    int(u, 'cost', u.cost, 0, 100_000);
    int(u, 'buildTicks', u.buildTicks, 1, 32_767);
    if (new Set(u.builtAt).size !== u.builtAt.length) errors.push(`${u.id}: duplicate builtAt`);
    int(u, 'hp', u.hp, 1, 32_767);
    int(u, 'radius', u.radius, 16, 512);
    int(u, 'speed', u.speed, 1, 2048);
    int(u, 'vision', u.vision, 1, 60);
    if (!ARMOURS.includes(u.armour)) errors.push(`${u.id}: unknown armour "${u.armour}"`);
    const w = u.weapon;
    if (!WEAPON_KINDS.includes(w.kind)) errors.push(`${u.id}: unknown weapon kind "${w.kind}"`);
    if (!DAMAGE_TYPES.includes(w.type)) errors.push(`${u.id}: unknown damage type "${w.type}"`);
    int(u, 'weapon.damage', w.damage, 1, 65_535);
    int(u, 'weapon.cooldownTicks', w.cooldownTicks, 1, 600);
    int(u, 'weapon.range', w.range, 64, 80 * M);
    if (w.kind === 'melee' && w.range > 3 * M)
      errors.push(`${u.id}: melee weapon.range ${w.range} is over 3 m`);
    if (w.kind === 'artillery') {
      int(u, 'weapon.minRange', w.minRange ?? -1, 0, w.range - 1);
      int(u, 'weapon.radius', w.radius ?? -1, 64, 20 * M);
      int(u, 'weapon.flightTicks', w.flightTicks ?? -1, 1, 100);
      int(u, 'weapon.deployTicks', w.deployTicks ?? -1, 0, 200);
    } else if (
      w.minRange !== undefined ||
      w.radius !== undefined ||
      w.flightTicks !== undefined ||
      w.deployTicks !== undefined
    ) {
      errors.push(
        `${u.id}: only artillery weapons take minRange, radius, flightTicks, deployTicks`,
      );
    }
    if (u.formations.length === 0) errors.push(`${u.id}: formations must not be empty`);
    for (const f of u.formations)
      if (!FORMATIONS.includes(f)) errors.push(`${u.id}: unknown formation "${f}"`);
    if (new Set(u.formations).size !== u.formations.length)
      errors.push(`${u.id}: duplicate formation`);
    if (u.abilities.length > 2)
      errors.push(`${u.id}: at most 2 abilities, got ${u.abilities.length}`);
    if (knownAbilities)
      for (const a of u.abilities)
        if (!knownAbilities.has(a)) errors.push(`${u.id}: ability "${a}" does not resolve`);
    if (u.render.mesh === '') errors.push(`${u.id}: render.mesh must not be empty`);
    if (!u.render.anims.includes('idle') || !u.render.anims.includes('die'))
      errors.push(`${u.id}: render.anims needs at least idle and die`);
  }
  return errors;
}
