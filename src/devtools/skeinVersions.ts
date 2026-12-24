import type { ExternalVersion } from './unitLab';
import skeinThreadlingP4Url from './assets/skein-threadling-p4.glb?url';
import skeinKnotP3Url from './assets/skein-knot-p3.glb?url';
import skeinSpitterP4Url from './assets/skein-spitter-p4.glb?url';
import skeinWeaverP3Url from './assets/skein-weaver-p3.glb?url';
import skeinBurrowerP3Url from './assets/skein-burrower-p3.glb?url';
import skeinLoomP5Url from './assets/skein-loom-p5.glb?url';
import skeinDriftsporeP2Url from './assets/skein-driftspore-p2.glb?url';
import skeinHeartknotP2Url from './assets/skein-heartknot-p2.glb?url';
import skeinThornbedP2Url from './assets/skein-thornbed-p2.glb?url';
import skeinDeepwellP3Url from './assets/skein-deepwell-p3.glb?url';
import skeinWellspringP3Url from './assets/skein-wellspring-p3.glb?url';
import skeinThreadlingP5Url from './assets/skein-threadling-p5.glb?url';

/**
 * Unit lab versions for the Skein faction models built in 3D Builds (rigid parts, procedural motion).
 * Revision numbers start at v80 (Halden has v39 to v59, Kilnborn v60 to v79) so they never clash with the other asset threads.
 */
const SKEIN_REV = 79;
const CREATURE_CAMERA = { dist: 12, ty: 0.55 };

export const SKEIN_EXTERNALS: ExternalVersion[] = [
  {
    rev: SKEIN_REV + 1,
    url: skeinThreadlingP4Url,
    label: 'Threadling pass 4: kite shell, long legs, mane, trimmed to 896 tris',
    tag: 'Threadling pass 4 in rigid parts on the hexapod rig; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/skein-threadlings.jpg',
    fit: 1.2,
    camera: CREATURE_CAMERA,
    rig: true,
  },
  {
    rev: SKEIN_REV + 2,
    url: skeinSpitterP4Url,
    label: 'Spitter pass 4: wedge body high at the rear, big bladders, flared nozzle',
    tag: 'Spitter in rigid parts on the hexapod rig; use Motion to play idle, walk, attack and die (bladders pulse)',
    baked: true,
    sheet: '/assets/unit-lab/skein-spitter.jpg',
    fit: 1.3,
    camera: CREATURE_CAMERA,
    rig: true,
  },
  {
    rev: SKEIN_REV + 3,
    url: skeinKnotP3Url,
    label: 'Knot pass 3: knotted mass on trunk legs, 796 tris',
    tag: 'Knot in rigid parts on the hexapod rig; use Motion to play idle, walk, attack and die (orbs pulse)',
    baked: true,
    sheet: '/assets/unit-lab/skein-knot.jpg',
    fit: 1.6,
    camera: { dist: 14, ty: 0.7 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 4,
    url: skeinWeaverP3Url,
    label: 'Weaver pass 3: larger shell, four long legs, two feeler arms, glands',
    tag: 'Weaver on the quadruped rig with two feeler arms; use Motion to play idle, walk, attack and die (glands pulse)',
    baked: true,
    sheet: '/assets/unit-lab/skein-weavers.jpg',
    fit: 1.9,
    camera: { dist: 16, ty: 0.95 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 5,
    url: skeinBurrowerP3Url,
    label: 'Burrower pass 3: overlapping bands, digging claws',
    tag: 'Burrower on the quadruped rig with two digging claws; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/skein-burrower.jpg',
    fit: 0.95,
    camera: { dist: 11, ty: 0.45 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 6,
    url: skeinLoomP5Url,
    label: 'Loom pass 5: massive root torso, fan canopy, 776 tris',
    tag: 'Loom on the quadruped rig: four root pillars carry the canopy; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/skein-loom.jpg',
    fit: 4.2,
    camera: { dist: 26, ty: 2.0 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 7,
    url: skeinDriftsporeP2Url,
    label: 'Driftspore pass 2: floating pod, tips over and sinks when it dies',
    tag: 'Driftspore floats: Motion drifts and bobs it, the filaments sway; attack lunges, die drops it to the ground',
    baked: true,
    sheet: '/assets/unit-lab/skein-driftspore.jpg',
    fit: 1.9,
    camera: { dist: 14, ty: 0.9 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 8,
    url: skeinHeartknotP2Url,
    label: 'Heartknot pass 2: root arch, glowing bulb',
    tag: 'Heartknot (the Skein core): static structure, the bulb and orbs pulse',
    baked: true,
    sheet: '/assets/unit-lab/skein-heartknot.jpg',
    fit: 4.0,
    camera: { dist: 28, ty: 1.8 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 9,
    url: skeinThornbedP2Url,
    label: 'Thornbed pass 2: five spines, gland',
    tag: 'Thornbed: static fieldwork, the spines sway slightly and the gland pulses',
    baked: true,
    sheet: '/assets/unit-lab/skein-thornbed.jpg',
    fit: 2.7,
    camera: { dist: 20, ty: 1.2 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 10,
    url: skeinDeepwellP3Url,
    label: 'Deepwell pass 3: terraced basin, thorn-fin',
    tag: 'Deepwell: static structure, terraced basin with a pool and a thorn-fin',
    baked: true,
    sheet: '/assets/unit-lab/skein-deepwell.jpg',
    fit: 3.0,
    camera: { dist: 30, ty: 1.0 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 11,
    url: skeinWellspringP3Url,
    label: 'Wellspring pass 3: slate ring, crystals, open glowing pool',
    tag: 'Wellspring (neutral resource): static, the crystals pulse',
    baked: true,
    sheet: '/assets/unit-lab/shared-wellspring.jpg',
    fit: 3.1,
    camera: { dist: 22, ty: 1.3 },
    rig: true,
  },
  {
    rev: SKEIN_REV + 12,
    url: skeinThreadlingP5Url,
    label: 'Skein Threadling (sheet projected)',
    tag: 'pass 5',
    baked: true,
    sheet: '/assets/unit-lab/skein-threadlings.jpg',
    fit: 1.2,
    camera: CREATURE_CAMERA,
    rig: true,
  },
];
