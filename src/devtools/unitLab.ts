import '../ui/theme.css';
import {
  ACESFilmicToneMapping,
  BufferAttribute,
  CircleGeometry,
  Color,
  DataTexture,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { createLook } from '../render/look/look';
import { createUnitMaterial } from '../render/materials/unitMaterial';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildWarden, type Stance, type TeamStyle } from '../render/units/procedural/warden';
import { WARDEN_REVISIONS } from '../render/units/procedural/wardenRev';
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

const params = new URLSearchParams(location.search);
const VIEWS = ['front', 'side', 'rear', 'raised', 'turntable'] as const;
type View = (typeof VIEWS)[number];
const CLIP_NAMES = ['idle', 'walk', 'attack', 'die'] as const;
const CROWDS = [1, 100, 1000, 5000, 10000];

const state = {
  view: (VIEWS as readonly string[]).includes(params.get('view') ?? '')
    ? (params.get('view') as View)
    : 'front',
  clip: Math.max(0, CLIP_NAMES.indexOf((params.get('clip') ?? 'idle') as 'idle')),
  stance: (params.get('stance') === 'brace' ? 'brace' : 'carry') as Stance,
  lod: (params.get('lod') === '1' ? 1 : 0) as 0 | 1,
  rev: Math.min(WARDEN_REVISIONS, Math.max(0, Number(params.get('v') ?? WARDEN_REVISIONS) || 0)),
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

function build(): void {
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
  material = createUnitMaterial({
    look,
    heightTexture,
    samples: 2,
    cellSize: MAP,
    vat,
    clips: clipTable(asset),
    frameStep: state.lod === 1 ? 2 : 1,
    ...(detailTexture ? { detail: detailTexture } : {}),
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
  if (detailTexture && asset.uvs)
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
  const dist = Number(params.get('dist')) || (state.crowd === 1 ? 7.6 : 9.2 + span * 1.3);
  const target = params.has('ty') ? Number(params.get('ty')) : state.crowd === 1 ? 0.95 : 0.4;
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
  Array.from({ length: WARDEN_REVISIONS + 1 }, (_, i) => ({
    text: i === 0 ? 'v0 first cut' : i === 9 ? 'v9 game mesh + baked detail' : `v${i}`,
    value: i,
  })),
  () => state.rev,
  (v) => {
    state.rev = v;
    build();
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
  material!.uniforms['uTime']!.value = t;
  controls.update();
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
