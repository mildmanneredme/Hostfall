import { FACTIONS, type Faction } from '../render/units/recipes';
import { isQualityName, type QualityName } from '../render/quality';

export const SCENE_NAMES = ['march', 'swarm', 'clash', 'pan', 'vista'] as const;
export type SceneName = (typeof SCENE_NAMES)[number];

/** `fit` frames the whole fight (clash); the others hold a named zoom stop. */
export const ZOOM_MODES = ['fit', 'close', 'battle', 'theatre', 'strategic'] as const;
export type ZoomMode = (typeof ZOOM_MODES)[number];

export interface BenchParams {
  readonly scene: SceneName;
  readonly soldiers: number;
  readonly quality: QualityName;
  /** Clash framing; the other scenes ignore it. */
  readonly zoom: ZoomMode;
  /** Forces one LOD for the whole run (0 to 3) so a run measures that level; undefined picks by zoom. */
  readonly lod: 0 | 1 | 2 | 3 | undefined;
  /** Measured seconds, after the warm-up. */
  readonly seconds: number;
  /** Seconds drawn before measuring starts (shader compile, first uploads). */
  readonly warmup: number;
  /** Pixel-ratio cap override; undefined keeps the preset's cap. */
  readonly dpr: number | undefined;
  /** Freezes every animation clock at this many seconds (`time=`), for repeatable shots. */
  readonly time: number | undefined;
  /** Map id (`map=open-field`); live scenes default to the first map, scripted ones to the placeholder terrain. */
  readonly map: string | undefined;
  /** World y of a water plane over the map (`water=`), to see the water shader; none by default. */
  readonly water: number | undefined;
  /** Factions of the two armies in `clash` and `pan` (`factions=skein,kilnborn`; one name is used for both). */
  readonly factions: readonly [Faction, Faction];
  /** Draws every team in the same grey (`neutral=1`), to judge a faction's silhouette without team colour. */
  readonly neutral: boolean;
  /** Unit models to load (`models=sample` loads the sample manifest); none by default so runs stay procedural. */
  readonly models: string | undefined;
  /** Start straight away; `autostart=0` waits for the Start button. */
  readonly autostart: boolean;
}

/** Scenes the sim worker runs; they need a map. */
export const LIVE_SCENES: readonly SceneName[] = ['march', 'swarm'];

export const DEFAULTS = {
  scene: 'clash',
  soldiers: 10_000,
  quality: 'medium',
  seconds: 10,
  warmup: 1,
} as const;

const MAX_SOLDIERS = 16_300;
const MAX_SECONDS = 600;

function number(value: string | null, fallback: number): number {
  if (value === null || value.trim() === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function forcedLod(value: string | null): BenchParams['lod'] {
  return value === '0' || value === '1' || value === '2' || value === '3'
    ? (Number(value) as 0 | 1 | 2 | 3)
    : undefined;
}

function parseFactions(value: string | null): readonly [Faction, Faction] {
  const names = (value ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter((n): n is Faction => (FACTIONS as readonly string[]).includes(n));
  const first = names[0] ?? 'compact';
  return [first, names[1] ?? first];
}

/** Reads `/bench?scene=clash&soldiers=10000&quality=medium&seconds=30` style parameters. */
export function parseBenchParams(search: string): BenchParams {
  const q = new URLSearchParams(search);
  const scene = q.get('scene');
  const quality = q.get('quality');
  const zoom = q.get('zoom');
  const dpr = number(q.get('dpr'), 0);
  return {
    scene: (SCENE_NAMES as readonly string[]).includes(scene ?? '')
      ? (scene as SceneName)
      : DEFAULTS.scene,
    // `n` is the same alias the game page uses.
    soldiers: Math.round(
      Math.min(
        MAX_SOLDIERS,
        Math.max(0, number(q.get('soldiers') ?? q.get('n'), DEFAULTS.soldiers)),
      ),
    ),
    quality: isQualityName(quality) ? quality : DEFAULTS.quality,
    zoom: (ZOOM_MODES as readonly string[]).includes(zoom ?? '') ? (zoom as ZoomMode) : 'fit',
    lod: forcedLod(q.get('lod')),
    seconds: Math.min(MAX_SECONDS, Math.max(0.5, number(q.get('seconds'), DEFAULTS.seconds))),
    warmup: Math.min(30, Math.max(0, number(q.get('warmup'), DEFAULTS.warmup))),
    dpr: dpr > 0 ? dpr : undefined,
    time: q.get('time') === null ? undefined : Math.max(0, number(q.get('time'), 0)),
    map: q.get('map') ?? undefined,
    water: q.get('water') === null ? undefined : number(q.get('water'), 0),
    factions: parseFactions(q.get('factions')),
    neutral: q.get('neutral') === '1',
    models: q.get('models') ?? undefined,
    autostart: q.get('autostart') !== '0',
  };
}
