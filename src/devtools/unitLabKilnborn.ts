import { WARDEN_REVISIONS } from '../render/units/procedural/wardenRev';
import type { ExternalVersion } from './unitLab';
import kilnguardR1Url from './assets/kilnborn/kilnguard-r1.glb?url';

/**
 * Kilnborn models built in 3D Builds (docs/art/rigged-cad-parts.md, docs/art/rig-variants.md). Lab only: none of these
 * run in a match. They have their own block of lab revisions (WARDEN_REVISIONS + 200 and up) so work on other factions
 * does not clash with these numbers.
 */
const K = WARDEN_REVISIONS + 200;
export const KILNBORN_VERSIONS: ExternalVersion[] = [
  {
    rev: K + 1,
    url: kilnguardR1Url,
    label: 'Kilnborn Kilnguard pass 1 (rigged)',
    tag: 'Kilnguard pass 1, rigid parts on the humanoid rig; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-kilnguard.jpg',
    fit: 1.9,
    rig: true,
  },
];
