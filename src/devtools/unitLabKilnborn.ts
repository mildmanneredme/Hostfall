import type { ExternalVersion } from './unitLab';
import kilnguardR1Url from './assets/kilnborn/kilnguard-r1.glb?url';
import crucibleR1Url from './assets/kilnborn/crucible-r1.glb?url';
import coreR1Url from './assets/kilnborn/core-r1.glb?url';

/**
 * Kilnborn models built in 3D Builds (docs/art/rigged-cad-parts.md, docs/art/rig-variants.md). Lab only: none of these
 * run in a match. They have their own block of lab revisions (v60 to v79) so work on other factions
 * does not clash with these numbers.
 */
const K = 59;
export const KILNBORN_VERSIONS: ExternalVersion[] = [
  {
    rev: K + 1, // v60
    url: kilnguardR1Url,
    label: 'Kilnborn Kilnguard pass 1 (rigged)',
    tag: 'Kilnguard pass 1, rigid parts on the humanoid rig; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-kilnguard.jpg',
    fit: 1.9,
    rig: true,
  },
  {
    rev: K + 2,
    url: coreR1Url,
    label: 'Kilnborn Core pass 2',
    tag: 'Core pass 2: hex slab with its cage, lying face up (static pickup)',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-core.jpg',
    fitMax: 1.5,
  },
  {
    rev: K + 3,
    url: crucibleR1Url,
    label: 'Kilnborn Crucible pass 1 (rigged)',
    tag: 'Crucible pass 1: drum, feet, cradle and tilting bowl; Motion plays idle, shuffle, pour (attack) and collapse',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-crucible.jpg',
    fit: 1.9,
    rig: 'variant',
  },
];
