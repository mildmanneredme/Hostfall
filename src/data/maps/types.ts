/**
 * Map definitions are typed constant data (docs/03 section 8). All coordinates are whole
 * metres so the sim can rasterize them with integer maths. The map is `cells * cellM` metres
 * on a side; the nav grid has one cell per `cellM` metres.
 */

/** What a nav cell is. Values are stored in the nav grid's class array. */
export const CellClass = {
  /** Walkable, base cost. */
  Open: 0,
  /** Walkable, slower (higher path cost). */
  Rough: 1,
  /** Not walkable. */
  Blocked: 2,
  /** Walkable, base cost, soldiers in it take cover bonuses (M5). */
  Cover: 3,
} as const;
export type CellClass = (typeof CellClass)[keyof typeof CellClass];

export interface RectShape {
  readonly shape: 'rect';
  /** Inclusive lower corner and exclusive upper corner, in metres. */
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

export interface CircleShape {
  readonly shape: 'circle';
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export type Shape = RectShape | CircleShape;

/** A painted area. Later features overwrite earlier ones. */
export type Feature = Shape & { readonly kind: CellClass };

export interface Point {
  readonly x: number;
  readonly z: number;
}

export interface Hill {
  readonly x: number;
  readonly z: number;
  /** Radius of influence, metres. */
  readonly r: number;
  /** Height at the centre, metres. */
  readonly h: number;
}

export interface MapDef {
  readonly id: string;
  readonly name: string;
  /** Nav cells per side. */
  readonly cells: number;
  /** Metres per nav cell. */
  readonly cellM: number;
  /** Seed for decoration noise and the height field. */
  readonly seed: number;
  /** Rolling-noise amplitude in metres; hills add to it. */
  readonly noiseM: number;
  readonly hills: readonly Hill[];
  readonly features: readonly Feature[];
  /** One per player slot, in slot order. */
  readonly starts: readonly Point[];
  /** Resource sites (M7). */
  readonly wellsprings: readonly Point[];
}
