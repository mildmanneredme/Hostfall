import { CHOKE_POINTS } from './chokePoints';
import { OPEN_FIELD } from './openField';
import type { MapDef } from './types';

export { CellClass } from './types';
export type { Feature, Hill, MapDef, Point, Shape } from './types';
export { CHOKE_POINTS, OPEN_FIELD };

/** Every shipped map, in menu order. */
export const MAPS: readonly MapDef[] = [OPEN_FIELD, CHOKE_POINTS];
