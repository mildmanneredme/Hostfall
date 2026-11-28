import {
  buildFactionUnit,
  buildShadowProxy,
  FACTIONS,
  type Faction,
  UNIT_ROLES,
  type UnitRole,
} from './recipes';
import type { UnitAsset } from './vat';

/**
 * The unit types the renderer knows: every faction recipe at every role, indexed
 * `faction * 4 + role`. The ids are what the snapshot's unit type field carries (the first
 * four are Compact, which is what the scripted `march` scenario uses).
 */
export interface UnitType {
  readonly name: string;
  readonly faction: Faction;
  readonly role: UnitRole;
}

export const UNIT_TYPES: readonly UnitType[] = FACTIONS.flatMap((faction) =>
  UNIT_ROLES.map((role) => ({ name: `${faction}-${role}`, faction, role })),
);

export const UNIT_TYPE_COUNT = UNIT_TYPES.length;
/** Unit types per faction; the first type of a faction is `faction index * ROLES_PER_FACTION`. */
export const ROLES_PER_FACTION = UNIT_ROLES.length;

/** First unit type id of a faction. */
export function factionBase(faction: Faction): number {
  return FACTIONS.indexOf(faction) * ROLES_PER_FACTION;
}

/** The unit's mesh and clips at `detail` 0 (L0, full) or 1 (L1, reduced). */
export function buildUnitAsset(type: UnitType, detail: 0 | 1 = 0): UnitAsset {
  return buildFactionUnit(type.faction, type.role, detail);
}

/** The few-dozen-triangle body used to cast the sun shadow of L1 soldiers. */
export function buildShadowAsset(type: UnitType): UnitAsset {
  return buildShadowProxy(type.faction, type.role);
}
