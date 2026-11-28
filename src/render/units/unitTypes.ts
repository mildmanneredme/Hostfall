import { BoxGeometry, type BufferGeometry, ConeGeometry, CylinderGeometry, Vector3 } from 'three';

/**
 * Placeholder unit types for the M1 render spike: four silhouettes that differ in size
 * and shape so they can be told apart from above. M1-T3 replaces them with procedural
 * meshes and animation clips; the unit type ids are what the snapshot carries.
 */
export interface PlaceholderUnitType {
  readonly name: string;
  readonly baseColour: Vector3;
  /** Geometry with the origin at the feet, standing on y = 0, height up to 1 along y. */
  createGeometry(): BufferGeometry;
}

function lifted(geometry: BufferGeometry, y: number): BufferGeometry {
  geometry.translate(0, y, 0);
  return geometry;
}

export const UNIT_TYPES: readonly PlaceholderUnitType[] = [
  {
    name: 'rifle',
    baseColour: new Vector3(0.32, 0.3, 0.26),
    createGeometry: () => lifted(new ConeGeometry(0.4, 1.8, 6), 0.9),
  },
  {
    name: 'shield',
    baseColour: new Vector3(0.38, 0.36, 0.34),
    createGeometry: () => lifted(new BoxGeometry(0.9, 1.7, 0.7), 0.85),
  },
  {
    name: 'skirmisher',
    baseColour: new Vector3(0.26, 0.3, 0.28),
    createGeometry: () => lifted(new CylinderGeometry(0.22, 0.3, 1.8, 6), 0.9),
  },
  {
    name: 'crew',
    baseColour: new Vector3(0.4, 0.34, 0.28),
    createGeometry: () => lifted(new BoxGeometry(1.8, 1.2, 1.8), 0.6),
  },
];

export const UNIT_TYPE_COUNT = UNIT_TYPES.length;
