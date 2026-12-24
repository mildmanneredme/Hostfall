import type { ExternalVersion } from './unitLab';
import kilnguardR1Url from './assets/kilnborn/kilnguard-r1.glb?url';
import crucibleR1Url from './assets/kilnborn/crucible-r1.glb?url';
import foundryR1Url from './assets/kilnborn/foundry-r1.glb?url';
import cinderR1Url from './assets/kilnborn/cinder-r1.glb?url';
import glazierR1Url from './assets/kilnborn/glazier-r1.glb?url';
import emberwakeR1Url from './assets/kilnborn/emberwake-r1.glb?url';
import arbalestR1Url from './assets/kilnborn/arbalest-r1.glb?url';
import coreR1Url from './assets/kilnborn/core-r1.glb?url';

/**
 * Kilnborn models built in 3D Builds (docs/art/rigged-cad-parts.md, docs/art/rig-variants.md). Lab only: none of these
 * run in a match. They have their own block of lab revisions (v60 to v79) so work on other factions
 * does not clash with these numbers.
 */
export const KILNBORN_VERSIONS: ExternalVersion[] = [
  {
    rev: 60,
    url: kilnguardR1Url,
    label: 'Kilnborn Kilnguard pass 1 (rigged)',
    tag: 'Kilnguard pass 1, rigid parts on the humanoid rig; use Motion to play idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-kilnguard.jpg',
    fit: 1.9,
    rig: true,
  },
  {
    rev: 61,
    url: coreR1Url,
    label: 'Kilnborn Core pass 2',
    tag: 'Core pass 2: hex slab with its cage, lying face up (static pickup)',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-core.jpg',
    fitMax: 1.5,
  },
  {
    rev: 62,
    url: crucibleR1Url,
    label: 'Kilnborn Crucible pass 1 (rigged)',
    tag: 'Crucible pass 1: drum, feet, cradle and tilting bowl; Motion plays idle, shuffle, pour (attack) and collapse',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-crucible.jpg',
    fit: 1.9,
    rig: 'variant',
  },
  {
    rev: 63,
    url: foundryR1Url,
    label: 'Kilnborn Walking Foundry pass 1 (rigged, hexapod)',
    tag: 'Walking Foundry (deployed) pass 1: hull and six two-part legs; Motion plays idle, tripod walk, lurch and collapse',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-foundry.jpg',
    fit: 1.7,
    rig: 'variant',
  },
  {
    rev: 64,
    url: cinderR1Url,
    label: 'Kilnborn Cinder pass 1 (rigged)',
    tag: 'Cinder pass 1: hovering scout: fins flutter, lunge, nose-dive; Motion plays idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-cinder.jpg',
    fit: 1.4,
    rig: 'variant',
  },
  {
    rev: 65,
    url: glazierR1Url,
    label: 'Kilnborn Glazier pass 1 (rigged)',
    tag: 'Glazier pass 1: four-legged support unit with two clamp arms; Motion plays idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-glaziers.jpg',
    fit: 1.9,
    rig: 'variant',
  },
  {
    rev: 66,
    url: emberwakeR1Url,
    label: 'Kilnborn Emberwake pass 1 (rigged)',
    tag: 'Emberwake pass 1: quadruped striker with vent fins; Motion plays idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-emberwake.jpg',
    fitMax: 2.4,
    rig: 'variant',
  },
  {
    rev: 67,
    url: arbalestR1Url,
    label: 'Kilnborn Arbalest pass 1 (rigged)',
    tag: 'Arbalest pass 1: vase-bodied biped, built without its lance (the kit supplies the prop); Motion plays idle, walk, attack and die',
    baked: true,
    sheet: '/assets/unit-lab/kilnborn-arbalest.jpg',
    fit: 2.0,
    rig: true,
  },
];
