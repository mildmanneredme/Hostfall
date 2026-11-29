import type { UnitDef, WeaponKind } from '../../data/units';

/**
 * Per-unit-type numbers the combat systems read, flattened into typed arrays indexed by a
 * squad's `unitType` (the position of its definition in the list given to `createUnitTable`).
 * Systems never touch the definition objects in the tick.
 */
export interface UnitTable {
  readonly count: number;
  /** Weapon reach and artillery minimum range, Q8. */
  readonly range: Int32Array;
  readonly minRange: Int32Array;
  /** How far the squad looks for enemies, Q8 (the vision radius). */
  readonly acquire: Int32Array;
  readonly kind: Uint8Array;
  /** Weapon: damage per soldier in contact per attack, ticks between attacks, DamageTypeId. */
  readonly damage: Int32Array;
  readonly cooldown: Int32Array;
  readonly damageType: Uint8Array;
  /** Defence: ArmourId of the unit's soldiers. */
  readonly armour: Uint8Array;
  /** Artillery: blast radius (Q8), ticks from firing to landing, ticks to deploy. Zero otherwise. */
  readonly blast: Int32Array;
  readonly flight: Uint8Array;
  readonly deploy: Uint16Array;
  /** 1 for units that never fire or chase. */
  readonly unarmed: Uint8Array;
  /** 1 for banner units that attach to a squad. */
  readonly officer: Uint8Array;
  /** The {@link AbilityKind} in each of a unit's two ability slots, at `type * 2 + slot`. */
  readonly ability: Uint8Array;
}

/** What an ability does, named by the part of its id after the last dot (`compact.brace`). */
export const AbilityKind = { None: 0, Brace: 1, Volley: 2, Deploy: 3 } as const;
const ABILITY_BY_NAME: Record<string, number> = {
  brace: AbilityKind.Brace,
  volley: AbilityKind.Volley,
  deploy: AbilityKind.Deploy,
};

/** The {@link AbilityKind} an ability id names (the part after the last dot), or 0 for none. */
export function abilityKindOf(id: string | undefined): number {
  return id === undefined ? 0 : (ABILITY_BY_NAME[id.slice(id.lastIndexOf('.') + 1)] ?? 0);
}

export const DamageTypeId = { pierce: 0, crush: 1, burn: 2 } as const;
export const ArmourId = { light: 0, plated: 1, massive: 2 } as const;
export const WeaponKindId: Record<WeaponKind, number> = { melee: 0, ranged: 1, artillery: 2 };

export function createUnitTable(defs: readonly UnitDef[]): UnitTable {
  const n = defs.length;
  const t = {
    count: n,
    range: new Int32Array(n),
    minRange: new Int32Array(n),
    acquire: new Int32Array(n),
    kind: new Uint8Array(n),
    damage: new Int32Array(n),
    cooldown: new Int32Array(n),
    damageType: new Uint8Array(n),
    armour: new Uint8Array(n),
    blast: new Int32Array(n),
    flight: new Uint8Array(n),
    deploy: new Uint16Array(n),
    unarmed: new Uint8Array(n),
    officer: new Uint8Array(n),
    ability: new Uint8Array(n * 2),
  };
  for (let i = 0; i < n; i++) {
    const d = defs[i]!;
    t.range[i] = d.weapon.range;
    t.minRange[i] = d.weapon.minRange ?? 0;
    // Artillery must be able to see as far as it can shoot, whatever its crew's own sight.
    t.acquire[i] = Math.max(d.vision * 256, d.weapon.kind === 'artillery' ? d.weapon.range : 0);
    t.kind[i] = WeaponKindId[d.weapon.kind];
    t.damage[i] = d.weapon.damage;
    t.cooldown[i] = d.weapon.cooldownTicks;
    t.damageType[i] = DamageTypeId[d.weapon.type];
    t.armour[i] = ArmourId[d.armour];
    t.blast[i] = d.weapon.radius ?? 0;
    t.flight[i] = d.weapon.flightTicks ?? 0;
    t.deploy[i] = d.weapon.deployTicks ?? 0;
    t.unarmed[i] = d.unarmed ? 1 : 0;
    t.officer[i] = d.officer ? 1 : 0;
    for (let a = 0; a < 2; a++) {
      t.ability[i * 2 + a] = abilityKindOf(d.abilities[a]);
    }
  }
  return t;
}
