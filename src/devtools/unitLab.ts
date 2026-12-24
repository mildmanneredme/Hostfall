import '../ui/theme.css';
import {
  ACESFilmicToneMapping,
  AnimationMixer,
  Box3,
  Vector3,
  BufferAttribute,
  CircleGeometry,
  Color,
  DataTexture,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  DoubleSide,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  NoColorSpace,
  type Texture,
  TextureLoader,
  WebGLRenderer,
} from 'three';
import { createLook } from '../render/look/look';
import { createUnitMaterial } from '../render/materials/unitMaterial';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  buildWarden,
  setWardenUnwrap,
  type Stance,
  type TeamStyle,
} from '../render/units/procedural/warden';
import { WARDEN_UNWRAP } from './wardenUnwrap';
import { WARDEN_REVISIONS } from '../render/units/procedural/wardenRev';
import hyper3dUrl from './assets/hyper3d-warden-lab.glb?url';
import lofiUrl from './assets/warden-lofi.glb?url';
import lofiCleanUrl from './assets/warden-lofi-clean.glb?url';
import lofiC1Url from './assets/warden-lofi-c1.glb?url';
import lofiC2Url from './assets/warden-lofi-c2.glb?url';
import lofiC3Url from './assets/warden-lofi-c3.glb?url';
import cadDepotUrl from './assets/cad-depot.glb?url';
import cadConvoyUrl from './assets/cad-convoy.glb?url';
import cadSapperUrl from './assets/cad-sapper.glb?url';
import cadDepotR2Url from './assets/cad-depot-r2.glb?url';
import cadConvoyR2Url from './assets/cad-convoy-r2.glb?url';
import cadSapperR2Url from './assets/cad-sapper-r2.glb?url';
import cadDepotR3Url from './assets/cad-depot-r3.glb?url';
import cadDepotR3BUrl from './assets/cad-depot-r3-budget.glb?url';
import cadConvoyR3Url from './assets/cad-convoy-r3.glb?url';
import cadConvoyR3BUrl from './assets/cad-convoy-r3-budget.glb?url';
import cadSapperR3Url from './assets/cad-sapper-r3-baked.glb?url';
import cadSapperR3BUrl from './assets/cad-sapper-r3-budget.glb?url';
import cadDepotR4Url from './assets/cad-depot-r4.glb?url';
import cadDepotR4BUrl from './assets/cad-depot-r4-budget.glb?url';
import cadConvoyR4Url from './assets/cad-convoy-r4.glb?url';
import cadConvoyR4BUrl from './assets/cad-convoy-r4-budget.glb?url';
import cadDepotR5BUrl from './assets/cad-depot-r5-budget.glb?url';
import cadConvoyR5BUrl from './assets/cad-convoy-r5-budget.glb?url';
import cadSapperRig1Url from './assets/cad-sapper-rig1.glb?url';
import cadWardenRig2Url from './assets/cad-warden-rig2.glb?url';
import cadEnsignRig1Url from './assets/cad-ensign-rig1.glb?url';
import cadBulwarkRig2Url from './assets/cad-bulwark-rig2.glb?url';
import cadFusilierRig2Url from './assets/cad-fusilier-rig2.glb?url';
import cadOutriderRig3Url from './assets/cad-outrider-rig3.glb?url';
import kitFieldBatteryUrl from './assets/kit-field-battery.glb?url';
import { attachCadRig, type CadRigDriver } from './cadRig';
import { attachCreatureRig } from './creatureRig';
import { attachVariantRig } from './cadRigVariants';
import { KILNBORN_VERSIONS } from './unitLabKilnborn';
import { SKEIN_EXTERNALS } from './skeinVersions';
import cadDepotR6BUrl from './assets/cad-depot-r6-budget.glb?url';
import cadConvoyR6BUrl from './assets/cad-convoy-r6-budget.glb?url';
import cadSapperR4Url from './assets/cad-sapper-r4-baked.glb?url';
import cadSapperR4BUrl from './assets/cad-sapper-r4-budget.glb?url';
import { HALDEN_STRUCTURES } from './haldenStructures';
import bakeNormalUrl from './assets/warden-bake-normal-ao.png?url';
import bakeAlbedoUrl from './assets/warden-bake-albedo.jpg?url';
import {
  clipTable,
  createDetailTexture,
  createVatTexture,
  type UnitAsset,
} from '../render/units/vat';

/**
 * Unit lab: the procedural Halden Warden next to its reference sheet. Developer tool, a
 * separate entry from the game: `/unit-lab/?view=front&clip=walk&stance=carry&lod=0&crowd=1`.
 * `t=<seconds>` freezes time for reproducible shots. It uses the game's own unit material
 * (instanced, vertex-animation texture, look uniforms), so what it shows is what the game draws.
 */

setWardenUnwrap(WARDEN_UNWRAP);
const params = new URLSearchParams(location.search);
const VIEWS = ['front', 'side', 'rear', 'raised', 'turntable'] as const;
type View = (typeof VIEWS)[number];
const CLIP_NAMES = ['idle', 'walk', 'attack', 'die'] as const;
const CROWDS = [1, 100, 1000, 5000, 10000];

const BAKED_REV = WARDEN_REVISIONS;
const HYPER3D_REV = WARDEN_REVISIONS + 1;

/** Static GLB versions after the procedural revisions: the Hyper3D mesh and the low-fi cleanups. */
export interface ExternalVersion {
  rev: number;
  url: string;
  /** Version button label. */
  label: string;
  /** Pane tag. */
  tag: string;
  /** The file carries its own normals and maps (the Hyper3D mesh is untextured and re-lit here). */
  baked: boolean;
  /** Reference sheet for this version, when it is not the Warden's. */
  sheet?: string;
  /** Scale the model to this height in metres (buildings and wagons are far larger than a soldier). */
  fit?: number;
  /** Rigid parts named after the humanoid rig's bones: the lab plays the game's motions on it (docs/art/rigged-cad-parts.md). */
  /** Alternative to `fit` for wide, low things: scale so the longest side is this many metres. */
  fitMax?: number;
  rig?: boolean | 'variant';
  /** Camera distance and target height in metres, for models much wider than a soldier (default 7.6 and 0.95). */
  camera?: { dist: number; ty: number };
}
const EXTERNALS: ExternalVersion[] = [
  {
    rev: HYPER3D_REV,
    url: hyper3dUrl,
    label: 'Hyper3D (AI mesh, untextured)',
    tag: 'Hyper3D mesh (static, 35k triangles)',
    baked: false,
  },
  {
    rev: WARDEN_REVISIONS + 2,
    url: lofiUrl,
    label: 'Low-fi from Hyper3D (800 tris, baked)',
    tag: 'Low-fi from Hyper3D (static, baked)',
    baked: true,
  },
  {
    rev: WARDEN_REVISIONS + 3,
    url: lofiCleanUrl,
    label: 'Low-fi cleaner (784 tris)',
    tag: 'Low-fi cleaner (static, baked)',
    baked: true,
  },
  {
    rev: WARDEN_REVISIONS + 4,
    url: lofiC1Url,
    label: 'Cleanup 1: built shield (794 tris)',
    tag: 'Cleanup 1: built shield (static, baked)',
    baked: true,
  },
  {
    rev: WARDEN_REVISIONS + 5,
    url: lofiC2Url,
    label: 'Cleanup 2: no streaks, boots (795 tris)',
    tag: 'Cleanup 2: no streaks, own boots (static, baked)',
    baked: true,
  },
  {
    rev: WARDEN_REVISIONS + 6,
    url: lofiC3Url,
    label: 'Cleanup 3: sharper colour (795 tris)',
    tag: 'Cleanup 3: sharper colour (static, baked)',
    baked: true,
  },
  {
    rev: WARDEN_REVISIONS + 7,
    url: cadDepotUrl,
    label: 'Pilot: Depot from 3D Builds (7,056 tris)',
    tag: 'Depot from 3D Builds CAD (static, textured, 7,056 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 8,
    url: cadConvoyUrl,
    label: 'Pilot: Convoy wagon from 3D Builds (4,222 tris)',
    tag: 'Convoy wagon from 3D Builds CAD (static, textured, 4,222 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 9,
    url: cadSapperUrl,
    label: 'Pilot: Sapper from 3D Builds (1,820 tris)',
    tag: 'Sapper from 3D Builds CAD (static, sculpted, 1,820 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-sappers.jpg',
    fit: 1.8,
  },
  {
    rev: WARDEN_REVISIONS + 10,
    url: cadDepotR2Url,
    label: 'Depot pass 2: buttresses, gable verges, windows (7,600 tris)',
    tag: 'Depot pass 2 from 3D Builds CAD (static, textured, 7,600 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 11,
    url: cadConvoyR2Url,
    label: 'Wagon pass 2: open hood, bows, plaques, wheels (6,662 tris)',
    tag: 'Convoy wagon pass 2 from 3D Builds CAD (static, textured, 6,662 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 12,
    url: cadSapperR2Url,
    label: 'Sapper pass 2: stout build, beard, big hands (5,908 tris)',
    tag: 'Sapper pass 2 from 3D Builds CAD (static, sculpted, 5,908 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-sappers.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 13,
    url: cadDepotR3Url,
    label: 'Depot pass 3: gable truss, full detail (7,600 tris)',
    tag: 'Depot pass 3, full detail (static, textured, 7,600 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 14,
    url: cadDepotR3BUrl,
    label: 'Depot at budget (2,924 tris)',
    tag: 'Depot pass 3 at the 3,000-triangle structure budget (static, textured, 2,924 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 15,
    url: cadConvoyR3Url,
    label: 'Wagon pass 3: sun hubs, open hood, full detail (6,640 tris)',
    tag: 'Wagon pass 3, full detail (static, textured, 6,640 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 16,
    url: cadConvoyR3BUrl,
    label: 'Wagon at budget (890 tris)',
    tag: 'Wagon pass 3 near the 800-triangle budget (static, textured, 890 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 17,
    url: cadSapperR3Url,
    label: 'Sapper pass 3: sheet detail baked (2,696 tris)',
    tag: 'Sapper with the sheet projected onto the mesh (static, 2,696 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-sappers.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 18,
    url: cadSapperR3BUrl,
    label: 'Sapper at budget, sheet baked (958 tris)',
    tag: 'Sapper with the sheet projected, near the 800-triangle budget (static, 958 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-sappers.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 19,
    url: cadDepotR4Url,
    label: 'Depot pass 4: steeper roof, rear shutter, full detail (8,600 tris)',
    tag: 'Depot pass 4, full detail (static, textured, 8,600 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 20,
    url: cadDepotR4BUrl,
    label: 'Depot at budget, sheet baked (2,776 tris)',
    tag: 'Depot built simple at the 3,000-triangle budget with the sheet baked on (static, 2,776 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 21,
    url: cadConvoyR4Url,
    label: 'Wagon pass 4: longer body, end caps, full detail (7,560 tris)',
    tag: 'Wagon pass 4, full detail (static, textured, 7,560 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 22,
    url: cadConvoyR4BUrl,
    label: 'Wagon at budget, sheet baked (794 tris)',
    tag: 'Wagon built simple at the 800-triangle budget with the sheet baked on (static, 794 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 23,
    url: cadSapperR4Url,
    label: 'Sapper pass 4: sheet baked (2,722 tris)',
    tag: 'Sapper pass 4 with the sheet projected (static, 2,722 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-sappers.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 24,
    url: cadSapperR4BUrl,
    label: 'Sapper at budget, sheet baked (906 tris)',
    tag: 'Sapper pass 4 near the 800-triangle budget with the sheet projected (static, 906 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-sappers.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 25,
    url: cadDepotR5BUrl,
    label: 'Depot pass 5: raised view fixed, budget (2,776 tris)',
    tag: 'Depot pass 5 at budget: sheet projected only on faces that see it, swatches elsewhere (static, 2,776 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 26,
    url: cadConvoyR5BUrl,
    label: 'Wagon pass 5: continuous hoops, raised view fixed (1,224 tris)',
    tag: 'Wagon pass 5: continuous hoops, over the 800-triangle budget (static, 1,224 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 27,
    url: cadDepotR6BUrl,
    label: 'Depot pass 6: roof seams, gable truss, no base band (2,776 tris)',
    tag: 'Depot pass 6 at budget: roof read from the slope drawing, far gable mirrored, small parts in plain colour (static, 2,776 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-depot.jpg',
    fit: 1.5,
  },
  {
    rev: WARDEN_REVISIONS + 28,
    url: cadConvoyR6BUrl,
    label: 'Wagon pass 6: cleaner caps, drawbar and ring (1,554 tris)',
    tag: 'Wagon pass 6: more triangles for caps, hoops and ring, over the 800-triangle budget (static, 1,554 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-convoy.jpg',
    fit: 1.0,
  },
  {
    rev: WARDEN_REVISIONS + 29,
    url: cadSapperRig1Url,
    label: 'Sapper rigged: plays the game motions (906 tris)',
    tag: 'Sapper in rigid parts on the humanoid rig; use Motion to play idle, walk, attack and die (906 triangles)',
    baked: true,
    sheet: '/assets/unit-lab/halden-sappers.jpg',
    fit: 1.5,
    rig: true,
  },
  {
    rev: WARDEN_REVISIONS + 38,
    url: cadWardenRig2Url,
    label: 'Warden from 3D Builds, rigged (pass 4, 642 tris)',
    tag: 'Warden in 15 closed 3D Builds parts, one per bone, overlapping at the joints; sheet projected; Motion plays the game clips',
    baked: true,
    sheet: '/assets/unit-lab/halden-wardens.jpg',
    fit: 1.8,
    rig: true,
  },
  {
    rev: WARDEN_REVISIONS + 39,
    url: cadEnsignRig1Url,
    label: 'Ensign from 3D Builds, rigged (pass 3, 588 tris)',
    tag: 'Ensign rebuilt from the sheet outlines in closed parts, one per bone; the pole and banner stay upright with the body while the free arm swings',
    baked: true,
    sheet: '/assets/unit-lab/halden-ensign.jpg',
    fit: 1.7,
    rig: true,
  },
  {
    rev: WARDEN_REVISIONS + 40,
    url: cadBulwarkRig2Url,
    label: 'Bulwark from 3D Builds, rigged (pass 3, longer stride)',
    tag: 'Bulwark walker built in 3D Builds as one simplified solid shape; legs only, Motion plays the human walk on its legs',
    baked: true,
    sheet: '/assets/unit-lab/halden-bulwark.jpg',
    fit: 1.5,
    rig: true,
  },
  {
    rev: WARDEN_REVISIONS + 41,
    url: cadFusilierRig2Url,
    label: 'Fusilier from 3D Builds, rigged (pass 3, 716 tris)',
    tag: 'Fusilier built in 3D Builds from the sheet side and front outlines, no weapon (it comes from the game kit); sheet projected',
    baked: true,
    sheet: '/assets/unit-lab/halden-fusilier.jpg',
    fit: 1.9,
    rig: true,
  },
  {
    rev: WARDEN_REVISIONS + 42,
    url: cadOutriderRig3Url,
    label: 'Outrider from 3D Builds on the creature rig (pass 4, 728 tris)',
    tag: 'Outrider and mount built in 3D Builds, no weapon; every leg segment is a closed part overlapping at the joints; walks in diagonal pairs, rears to strike, falls on its side',
    baked: true,
    sheet: '/assets/unit-lab/halden-outrider.jpg',
    fit: 1.5,
    rig: true,
  },
  {
    rev: WARDEN_REVISIONS + 43,
    url: kitFieldBatteryUrl,
    label: 'Field Battery from the game kit (pass 2, 794 tris)',
    tag: 'Field Battery gun modelled with the game kit code (src/render/units/procedural/fieldBattery.ts), because 3D Builds will not model a gun; static, no motion',
    baked: true,
    sheet: '/assets/unit-lab/halden-field-battery.jpg',
    fit: 1.0,
    camera: { dist: 6.5, ty: 0.7 },
  },
  ...SKEIN_EXTERNALS,
  // Kilnborn models (own revision block, see unitLabKilnborn.ts).
  ...KILNBORN_VERSIONS,
];
// Halden structures and fieldworks from 3D Builds take versions 30 to 37 (v40 to v47); see haldenStructures.ts.
EXTERNALS.push(
  ...HALDEN_STRUCTURES.map((h, i) => ({
    rev: WARDEN_REVISIONS + 30 + i,
    url: h.url,
    label: h.label,
    tag: h.tag,
    baked: true,
    sheet: h.sheet,
    fit: h.fit,
  })),
);
const externalOf = (rev: number): ExternalVersion | undefined =>
  EXTERNALS.find((e) => e.rev === rev);
const isExternal = (rev: number): boolean => externalOf(rev) !== undefined;
const LAST_REV = Math.max(...EXTERNALS.map((e) => e.rev));
/** The Warden's last cleanup stays the default; the 3D Builds pilots are picked with the version list or ?v=. */
const DEFAULT_REV = WARDEN_REVISIONS + 6;

const state = {
  view: (VIEWS as readonly string[]).includes(params.get('view') ?? '')
    ? (params.get('view') as View)
    : 'front',
  clip: Math.max(0, CLIP_NAMES.indexOf((params.get('clip') ?? 'idle') as 'idle')),
  stance: (params.get('stance') === 'brace' ? 'brace' : 'carry') as Stance,
  lod: (params.get('lod') === '1' ? 1 : 0) as 0 | 1,
  rev: Math.min(LAST_REV, Math.max(0, Number(params.get('v') ?? DEFAULT_REV) || 0)),
  paused: params.get('pause') === '1',
  pausedT: 1,
  team: (params.get('team') === 'readable' ? 'readable' : 'sheet') as TeamStyle,
  crowd: Math.max(1, Number(params.get('crowd') ?? 1) || 1),
  neutral: params.get('neutral') === '1',
  detail: params.get('dmap') !== '0',
  frozen: params.has('t') ? Number(params.get('t')) : null,
  start: 0,
};

const MAP = 1000; // flat "map" of one 1,000 m texel; the lab stands on its middle
const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
const look = createLook(MAP, { renderer });
// A little brighter than the game's 0.58 so the unit reads against the pale sheet background.
renderer.toneMappingExposure = 0.9;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new Scene();
renderer.setClearColor(new Color('#a89f98'));
const ground = new Mesh(
  new CircleGeometry(40, 48).rotateX(-Math.PI / 2),
  new MeshBasicMaterial({ color: new Color('#a89f98'), toneMapped: false }),
);
ground.position.set(MAP / 2, -0.005, MAP / 2);
scene.add(ground);

const camera = new PerspectiveCamera(16, 3 / 2, 0.5, 200);

const heightTexture = new DataTexture(new Uint8Array(16), 2, 2);
heightTexture.needsUpdate = true;

const FLOATS = 12;
let mesh: Mesh | null = null;
let material: ReturnType<typeof createUnitMaterial> | null = null;
let detailTexture: ReturnType<typeof createDetailTexture> | null = null;
let triangles = 0;
let instances = 0;

/** The Hyper3D AI mesh: a static, simplified copy (see docs/perf/art/warden/hyper3d.md). */
/** Baked maps for revision 10 (see tools/warden-bake). flipY is off: file row 0 is v = 0. */
let bakeMaps: { normalAo: Texture; albedo: Texture } | null = null;
async function loadBakeMaps(): Promise<void> {
  if (bakeMaps) return;
  const loader = new TextureLoader();
  const load = async (url: string, srgb: boolean): Promise<Texture> => {
    const t = await loader.loadAsync(url);
    t.flipY = false;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  bakeMaps = {
    normalAo: await load(bakeNormalUrl, false),
    albedo: await load(bakeAlbedoUrl, true),
  };
}

let external: Group | null = null;
let rigDriver: CadRigDriver | null = null;
let hyper3dToken = 0;
let externalMixer: AnimationMixer | null = null;
async function showExternal(rev: number): Promise<void> {
  const token = ++hyper3dToken;
  const ext = externalOf(rev)!;
  const lofi = ext.baked;
  const [{ GLTFLoader }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js')]);
  const gltf = await new GLTFLoader().loadAsync(ext.url);
  if (state.rev !== rev || token !== hyper3dToken) return;
  const group = new Group();
  const lights = new Group();
  lights.add(new HemisphereLight(0xdfe6f0, 0x4a4238, 1.6));
  const sun = new DirectionalLight(0xfff1dc, 3);
  sun.position.set(-3, 6, -4);
  sun.target = group; // aim at the model, not the world origin
  lights.add(sun);
  const rim = new DirectionalLight(0xdce6ff, 1.6);
  rim.position.set(3, 4, 5);
  rim.target = group;
  lights.add(rim);
  gltf.scene.traverse((o) => {
    if (!(o instanceof Mesh) || lofi) return; // the low-fi file carries its own normals and maps
    o.geometry.computeVertexNormals();
    // The export's winding is inward-facing for computed normals, so flip them.
    const n = o.geometry.getAttribute('normal').array as Float32Array;
    for (let k = 0; k < n.length; k++) n[k] = -n[k]!;
    o.material = new MeshStandardMaterial({
      color: 0x9a9690,
      roughness: 0.6,
      metalness: 0.05,
      side: DoubleSide,
    });
  });
  group.add(gltf.scene, lights);
  group.position.set(MAP / 2, 0, MAP / 2);
  // The export faces +z; the lab's front camera looks from -z. Only the model turns, not the lights.
  // Rigged parts are already in the game's frame (facing -z).
  if (!ext.rig) gltf.scene.rotation.y = Math.PI;
  if (ext.fit || ext.fitMax) {
    // Fit the model to ext.fit metres tall (or its longest side to ext.fitMax), standing on the ground and centred, so the camera presets frame it.
    const box = new Box3().setFromObject(gltf.scene);
    const size = box.getSize(new Vector3());
    const k = ext.fitMax
      ? ext.fitMax / Math.max(size.x, size.y, size.z)
      : ext.fit! / (box.max.y - box.min.y);
    const c = box.getCenter(new Vector3());
    gltf.scene.scale.setScalar(k);
    gltf.scene.position.set(-c.x * k, -box.min.y * k, -c.z * k);
  }
  external = group;
  externalMixer = null;
  if (gltf.animations.length > 0) {
    // Structures with moving parts carry keyframe clips; they loop on the lab clock (frozen by ?t=).
    externalMixer = new AnimationMixer(gltf.scene);
    for (const clip of gltf.animations) externalMixer.clipAction(clip).play();
  }
  rigDriver =
    ext.rig === 'variant'
      ? attachVariantRig(gltf.scene)
      : ext.rig
        ? (attachCadRig(gltf.scene) ?? attachCreatureRig(gltf.scene))
        : null;
  scene.add(group);
  let tris = 0;
  gltf.scene.traverse((o) => {
    if (o instanceof Mesh)
      tris += (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3;
  });
  triangles = tris;
  instances = 1;
  state.start = performance.now() / 1000; // clips (the rigged die) start from their first frame
}

function build(): void {
  hyper3dToken++;
  rigDriver = null;
  const tag = document.getElementById('paneTag');
  if (tag) tag.textContent = externalOf(state.rev)?.tag ?? 'Procedural game asset (live)';
  const sheetImg = document.querySelector<HTMLImageElement>('.pane img');
  if (sheetImg)
    sheetImg.src = externalOf(state.rev)?.sheet ?? '/assets/unit-lab/halden-wardens.jpg';
  if (external) {
    scene.remove(external);
    externalMixer = null;
    external.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        const m = o.material as MeshStandardMaterial;
        for (const t of [m.map, m.normalMap, m.aoMap]) t?.dispose();
        m.dispose();
      }
    });
    external = null;
  }
  if (isExternal(state.rev)) {
    if (mesh) mesh.visible = false;
    void showExternal(state.rev);
    return;
  }
  if (mesh) mesh.visible = true;
  if (mesh) {
    scene.remove(mesh);
    mesh.geometry.dispose();
    material?.uniforms['uVat']?.value.dispose();
    material?.dispose();
  }
  const asset: UnitAsset = buildWarden(state.lod, state.stance, state.team, state.rev);
  const vat = createVatTexture(asset);
  // Detail atlas (revision 9, L0): freed with the mesh.
  detailTexture?.dispose();
  detailTexture =
    state.detail && state.lod === 0 && asset.uvs && asset.detail
      ? createDetailTexture(asset.detail)
      : null;
  const useBake = state.rev === BAKED_REV && state.lod === 0 && bakeMaps !== null && !!asset.uvs;
  material = createUnitMaterial({
    look,
    heightTexture,
    samples: 2,
    cellSize: MAP,
    vat,
    clips: clipTable(asset),
    frameStep: state.lod === 1 ? 2 : 1,
    ...(detailTexture ? { detail: detailTexture } : {}),
    ...(useBake && bakeMaps ? { bake: bakeMaps } : {}),
  });
  const n = state.crowd;
  const data = new Float32Array(n * FLOATS);
  // Crowd: a square grid facing the same way, owner and animation seed varied but fixed.
  const side = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const gx = n === 1 ? 0 : (i % side) - (side - 1) / 2;
    const gz = n === 1 ? 0 : Math.floor(i / side) - (side - 1) / 2;
    const x = MAP / 2 + gx * 1.6;
    const z = MAP / 2 + gz * 1.6;
    const o = i * FLOATS;
    data[o] = x;
    data[o + 1] = z;
    data[o + 2] = x;
    data[o + 3] = z;
    data[o + 4] = 0;
    data[o + 5] = 0;
    data[o + 6] = state.neutral ? 6 : i % 2 === 0 ? 0 : 1; // owner
    data[o + 7] = n === 1 ? 0 : (i * 97) % 256; // seed desynchronises clips
    data[o + 8] = state.clip; // clip id
    data[o + 9] = 0; // clip start time
  }
  const buffer = new InstancedInterleavedBuffer(data, FLOATS, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(new BufferAttribute(asset.indices, 1));
  geometry.setAttribute('position', new BufferAttribute(asset.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(asset.normals, 3));
  geometry.setAttribute('aColour', new BufferAttribute(asset.colours, 3));
  geometry.setAttribute('aSurf', new BufferAttribute(asset.surf, 2));
  if ((detailTexture || useBake) && asset.uvs)
    geometry.setAttribute('aDetail', new BufferAttribute(asset.uvs, 3));
  geometry.setAttribute('aPos', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aMeta', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('aAnim', new InterleavedBufferAttribute(buffer, 4, 8));
  geometry.instanceCount = n;
  mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  triangles = (asset.indices.length / 3) * n;
  instances = n;
  state.start = performance.now() / 1000;
  material.uniforms['uAlpha']!.value = 1;
}

const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.minDistance = 1.2;
controls.maxDistance = 60;
controls.touches = { ONE: 0, TWO: 2 }; // one finger rotates, two pinch to zoom

/** Camera presets that match the four sheet panels (subject centre about 0.95 m). */
function placeCamera(): void {
  const cx = MAP / 2;
  const cz = MAP / 2;
  const span = state.crowd === 1 ? 1 : Math.sqrt(state.crowd) * 1.6;
  const cam = externalOf(state.rev)?.camera;
  const dist =
    Number(params.get('dist')) || (state.crowd === 1 ? (cam?.dist ?? 7.6) : 9.2 + span * 1.3);
  const target = params.has('ty')
    ? Number(params.get('ty'))
    : state.crowd === 1
      ? (cam?.ty ?? 0.95)
      : 0.4;
  let az = 0;
  let el = 0.04;
  if (state.view === 'side') az = Math.PI / 2;
  else if (state.view === 'rear') az = Math.PI;
  else if (state.view === 'raised') {
    az = -0.62;
    el = 0.4;
  } else if (state.view === 'turntable') el = 0.12;
  // az 0 looks from the front (-z) towards the unit; az +90 degrees looks from its right (+x).
  camera.position.set(
    cx + dist * Math.cos(el) * Math.sin(az),
    target + dist * Math.sin(el),
    cz - dist * Math.cos(el) * Math.cos(az),
  );
  // The far plane must reach the back of a large crowd.
  camera.far = dist * 2 + span + 50;
  camera.updateProjectionMatrix();
  controls.target.set(cx, target, cz);
  controls.autoRotate = state.view === 'turntable';
  controls.autoRotateSpeed = 3;
  controls.update();
}

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// Controls --------------------------------------------------------------------------------
const bar = document.getElementById('bar') as HTMLElement;
const stats = document.getElementById('stats') as HTMLElement;
function group(label: string): HTMLElement {
  const g = document.createElement('div');
  g.className = 'group';
  const l = document.createElement('label');
  l.textContent = label;
  g.append(l);
  bar.append(g);
  return g;
}
function choice<T extends string | number>(
  label: string,
  options: readonly { text: string; value: T }[],
  get: () => T,
  set: (v: T) => void,
): void {
  const g = group(label);
  const buttons = options.map((o) => {
    const b = document.createElement('button');
    b.className = 'hf-button';
    b.textContent = o.text;
    b.onclick = () => {
      set(o.value);
      refresh();
    };
    g.append(b);
    return { b, o };
  });
  const refresh = (): void => {
    for (const { b, o } of buttons) b.setAttribute('aria-pressed', String(get() === o.value));
  };
  refresh();
}
choice(
  'Version',
  // Procedural revisions, then each static version by its own number (the Skein versions start at v80, so no gap buttons).
  [...Array.from({ length: WARDEN_REVISIONS + 1 }, (_, i) => i), ...EXTERNALS.map((e) => e.rev)]
    .sort((a, b) => a - b)
    .map((i) => ({
      text:
        i === 0
          ? 'v0 first cut'
          : i === 9
            ? 'v9 game mesh + baked detail'
            : i === BAKED_REV
              ? 'v10 baked from Hyper3D'
              : (externalOf(i)?.label ?? `v${i}`),
      value: i,
    })),
  () => state.rev,
  (v) => {
    state.rev = v;
    if (v === BAKED_REV) void loadBakeMaps().then(build);
    else build();
  },
);
choice(
  'View',
  [
    { text: 'Front', value: 'front' as View },
    { text: 'Side', value: 'side' as View },
    { text: 'Rear', value: 'rear' as View },
    { text: 'Raised', value: 'raised' as View },
    { text: 'Turntable', value: 'turntable' as View },
  ],
  () => state.view,
  (v) => {
    state.view = v;
    placeCamera();
  },
);
choice(
  'Motion',
  CLIP_NAMES.map((n, i) => ({ text: n[0]!.toUpperCase() + n.slice(1), value: i })),
  () => state.clip,
  (v) => {
    state.clip = v;
    build();
  },
);
choice(
  'Shield',
  [
    { text: 'Back-carry', value: 'carry' as Stance },
    { text: 'Brace', value: 'brace' as Stance },
  ],
  () => state.stance,
  (v) => {
    state.stance = v;
    build();
  },
);
choice(
  'Team colour',
  [
    { text: 'Sheet', value: 'sheet' as TeamStyle },
    { text: 'Readable', value: 'readable' as TeamStyle },
  ],
  () => state.team,
  (v) => {
    state.team = v;
    build();
  },
);
choice(
  'Detail map',
  [
    { text: 'On', value: 1 },
    { text: 'Off', value: 0 },
  ],
  () => (state.detail ? 1 : 0),
  (v) => {
    state.detail = v === 1;
    build();
  },
);
choice(
  'Detail',
  [
    { text: 'L0', value: 0 },
    { text: 'L1', value: 1 },
  ],
  () => state.lod,
  (v) => {
    state.lod = v as 0 | 1;
    build();
  },
);
choice(
  'Crowd',
  CROWDS.map((c) => ({ text: String(c), value: c })),
  () => state.crowd,
  (v) => {
    state.crowd = v;
    build();
    placeCamera();
  },
);
{
  const g = group('Model');
  const b = document.createElement('button');
  b.className = 'hf-button';
  b.textContent = 'Pause pose';
  b.setAttribute('aria-pressed', String(state.paused));
  b.onclick = () => {
    state.paused = !state.paused;
    b.setAttribute('aria-pressed', String(state.paused));
  };
  g.append(b);
}

// Loop ------------------------------------------------------------------------------------
resize();
if (state.rev === BAKED_REV) await loadBakeMaps();
build();
placeCamera();
let frames = 0;
let last = performance.now();
let ms = 0;
function frame(): void {
  const now = performance.now() / 1000;
  const t = state.frozen ?? (state.paused ? state.pausedT : now - state.start);
  if (!state.paused) state.pausedT = t;
  // Clips start at time 0 on each build, so the shader clock is the time since the build.
  if (material && !isExternal(state.rev)) material.uniforms['uTime']!.value = t;
  if (rigDriver) rigDriver.update(state.clip, t);
  controls.update();
  externalMixer?.setTime(t);
  const t0 = performance.now();
  renderer.render(scene, camera);
  ms += performance.now() - t0;
  frames++;
  const wall = performance.now();
  if (wall - last > 500) {
    const fps = (frames * 1000) / (wall - last);
    stats.textContent = `${instances.toLocaleString()} unit${instances === 1 ? '' : 's'} · ${triangles.toLocaleString()} triangles · ${renderer.info.render.calls} draw call${renderer.info.render.calls <= 2 ? '' : 's'} · ${fps.toFixed(0)} fps · ${(ms / frames).toFixed(1)} ms CPU/frame`;
    frames = 0;
    ms = 0;
    last = wall;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
