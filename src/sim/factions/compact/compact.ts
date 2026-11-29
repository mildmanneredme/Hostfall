import { COMPACT_STRUCTURES, COMPACT_UNITS } from '../../../data/compact';
import { createSquad, type World } from '../../core/world';
import { grantFlux, placeFinished, structureKindOf, unitTypeOf, type Economy } from '../../economy';
import type { FactionModule } from '../contract';

/**
 * Halden Compact (docs/02). This is the data and the starting position; supply, convoys,
 * morale and the faction panel arrive with M7-T3 to T7 as systems in this module.
 */

const M = 256;
const START_FLUX = 300;

/** The starting army: [unit id, squads, offset east of the Bastion in metres]. */
const START_ARMY: readonly (readonly [string, number, number])[] = [
  ['compact.sappers', 1, 10],
  ['compact.wardens', 2, 16],
  ['compact.fusiliers', 2, 22],
];

export const compact: FactionModule = {
  id: 'compact',
  units: COMPACT_UNITS,
  structures: COMPACT_STRUCTURES,
  builders: ['compact.sappers'],
  systems: [],
  initPlayer(w: World, econ: Economy, player: number, x: number, z: number, dir: 1 | -1 = 1): void {
    grantFlux(econ, player, START_FLUX);
    placeFinished(w, econ, player, structureKindOf(econ, 'compact.bastion'), x, z);
    let row = 0;
    for (const [id, squads, east] of START_ARMY) {
      const def = COMPACT_UNITS.find((u) => u.id === id)!;
      const type = unitTypeOf(econ, id);
      for (let k = 0; k < squads; k++) {
        createSquad(w, {
          owner: player,
          unitType: type,
          count: def.squadSize,
          hp: def.hp,
          x: x + dir * east * M,
          z: z + (row++ - 2) * 6 * M,
          facing: dir > 0 ? 16_384 : 49_152,
          formation: 0,
          stance: 0,
        });
      }
    }
  },
};
