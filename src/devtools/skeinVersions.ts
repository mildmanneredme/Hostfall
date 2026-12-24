import type { ExternalVersion } from './unitLab';
import skeinThreadlingP2Url from './assets/skein-threadling-p2.glb?url';
import skeinThreadlingP3Url from './assets/skein-threadling-p3.glb?url';

/**
 * Unit lab versions for the Skein faction models built in 3D Builds (rigid parts, procedural motion).
 * Revision numbers start at v80 (Halden has v39 to v59, Kilnborn v60 to v79) so they never clash with the other asset threads.
 */
const SKEIN_REV = 79;
const CREATURE_CAMERA = { dist: 12, ty: 0.55 };

export const SKEIN_EXTERNALS: ExternalVersion[] = [
  {
    rev: SKEIN_REV + 1,
    url: skeinThreadlingP2Url,
    label: 'Threadling pass 2: faceted carapace, teal knees',
    tag: 'Threadling in rigid parts on the hexapod rig; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/skein-threadlings.jpg',
    fit: 1.2,
    camera: CREATURE_CAMERA,
    rig: true,
  },
  {
    rev: SKEIN_REV + 2,
    url: skeinThreadlingP3Url,
    label: 'Threadling pass 3: taller kite shell, longer legs, full mane',
    tag: 'Threadling pass 3 in rigid parts on the hexapod rig; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/skein-threadlings.jpg',
    fit: 1.2,
    camera: CREATURE_CAMERA,
    rig: true,
  },
];
