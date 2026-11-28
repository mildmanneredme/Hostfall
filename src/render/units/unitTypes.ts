import { Vector3 } from 'three';
import { buildPlaceholderUnit, type PlaceholderRecipe } from './placeholder';
import type { UnitAsset } from './vat';

/**
 * The unit types of the M1 render spike. Each is a placeholder recipe (size, width, weapon
 * prop) that {@link buildPlaceholderUnit} bakes into the same asset shape real models will
 * use. The ids are what the snapshot's unit type field carries.
 */
export interface PlaceholderUnitType {
  readonly name: string;
  readonly baseColour: Vector3;
  readonly recipe: PlaceholderRecipe;
}

export const UNIT_TYPES: readonly PlaceholderUnitType[] = [
  {
    name: 'rifle',
    baseColour: new Vector3(0.32, 0.3, 0.26),
    recipe: { scale: 1, width: 1, prop: 'rifle' },
  },
  {
    name: 'shield',
    baseColour: new Vector3(0.38, 0.36, 0.34),
    recipe: { scale: 1, width: 1.3, prop: 'shield' },
  },
  {
    name: 'skirmisher',
    baseColour: new Vector3(0.26, 0.3, 0.28),
    recipe: { scale: 0.95, width: 0.85, prop: 'blade' },
  },
  {
    name: 'crew',
    baseColour: new Vector3(0.4, 0.34, 0.28),
    recipe: { scale: 1.15, width: 1.2, prop: 'crate' },
  },
];

export const UNIT_TYPE_COUNT = UNIT_TYPES.length;

/** The unit's mesh and clips at `detail` 0 (L0, full) or 1 (L1, reduced). */
export function buildUnitAsset(type: PlaceholderUnitType, detail: 0 | 1 = 0): UnitAsset {
  return buildPlaceholderUnit(type.recipe, detail);
}
