import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type DataTexture,
  type ShaderMaterial,
} from 'three';
import type { Look } from '../look/look';
import { createDecorMaterial } from '../materials/decorMaterial';
import { createGrassMaterial } from '../materials/grassMaterial';
import { createDecorModels, triangleCount } from './models';
import {
  CHUNK_METRES,
  DECOR_KINDS,
  PLACE_FLOATS,
  thinPlacements,
  type DecorKind,
  type DecorSet,
  type KindPlacements,
} from './scatter';

/** View widths (metres) above which scenery draws its coarse LOD and grass stops. */
export const LOD1_VIEW_WIDTH = 120;
export const GRASS_VIEW_WIDTH = 110;

/** Scenery and grass settings of a quality preset. */
export interface DecorQuality {
  /** Share of the scattered scenery kept, 0 to MAX_DENSITY. */
  readonly density: number;
  /** Always draw the coarse LOD (Low). */
  readonly coarseOnly: boolean;
  /** Grass window: spacing in metres and clumps per side; null for none. */
  readonly grass: { readonly spacing: number; readonly n: number } | null;
}

export interface DecorView {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface Decor {
  readonly group: Group;
  setQuality(quality: DecorQuality): void;
  /** Culls scenery to the view, picks the LOD and positions the grass window. */
  setView(view: DecorView): void;
  /** Triangles the scenery would draw at the current view (for tests and reports). */
  triangles(): number;
  dispose(): void;
}

interface KindState {
  readonly kind: DecorKind;
  readonly meshes: [Mesh, Mesh];
  readonly geometries: [InstancedBufferGeometry, InstancedBufferGeometry];
  readonly triangles: [number, number];
  readonly attribute: InstancedBufferAttribute;
  readonly material: ShaderMaterial;
  placements: KindPlacements;
  count: number;
}

/** Ground relief (up to ~34 m) plus a tall crown (11 m), seen at the 55 degree camera pitch, shift scenery on screen by up to about 30 ground metres along z. */
const CULL_ALLOWANCE = 30;
/** Scenery never moves, so x only needs the widest crown (about 4 m) and a margin. */
const CULL_PAD_X = 8;

const MATERIAL_SETTINGS: Record<DecorKind, { roughness: number; sway: number }> = {
  conifer: { roughness: 0.85, sway: 0.28 },
  broadleaf: { roughness: 0.8, sway: 0.35 },
  rock: { roughness: 0.9, sway: 0 },
};

/** One blade of three triangles: width fraction (z), height fraction (y), blade seed (x). */
function bladeGeometry(blades: number): BufferGeometry {
  const positions: number[] = [];
  for (let b = 0; b < blades; b++) {
    const seed = b / blades;
    const v = (h: number, side: number): void => {
      positions.push(seed, h, side);
    };
    v(0, -1);
    v(0, 1);
    v(0.5, -1);
    v(0, 1);
    v(0.5, 1);
    v(0.5, -1);
    v(0.5, -1);
    v(0.5, 1);
    v(1, 0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return g;
}

export interface DecorOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
  readonly set: DecorSet;
}

export function createDecor(options: DecorOptions): Decor {
  const { look, set } = options;
  const group = new Group();
  group.name = 'decor';
  const models = createDecorModels();

  const states: KindState[] = DECOR_KINDS.map((kind) => {
    const total = set.kinds[kind].data.length / PLACE_FLOATS;
    const attribute = new InstancedBufferAttribute(
      new Float32Array(Math.max(1, total) * PLACE_FLOATS),
      PLACE_FLOATS,
    );
    attribute.setUsage(DynamicDrawUsage);
    const material = createDecorMaterial({
      look,
      heightTexture: options.heightTexture,
      samples: options.samples,
      cellSize: options.cellSize,
      ...MATERIAL_SETTINGS[kind],
    });
    const build = (source: BufferGeometry): [InstancedBufferGeometry, Mesh] => {
      const g = new InstancedBufferGeometry();
      for (const name of ['position', 'normal', 'color', 'aWind'])
        g.setAttribute(name, source.getAttribute(name));
      g.setAttribute('aPlace', attribute);
      g.instanceCount = 0;
      const mesh = new Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.name = `decor-${kind}`;
      mesh.visible = false;
      group.add(mesh);
      return [g, mesh];
    };
    const [g0, m0] = build(models[kind].lod0);
    const [g1, m1] = build(models[kind].lod1);
    return {
      kind,
      meshes: [m0, m1],
      geometries: [g0, g1],
      triangles: [triangleCount(models[kind].lod0), triangleCount(models[kind].lod1)],
      attribute,
      material,
      placements: set.kinds[kind],
      count: 0,
    };
  });

  // Grass.
  const grassMaterial = createGrassMaterial({
    look,
    heightTexture: options.heightTexture,
    samples: options.samples,
    cellSize: options.cellSize,
  });
  const BLADES = 3;
  const bladeSource = bladeGeometry(BLADES);
  const grassGeometry = new InstancedBufferGeometry();
  grassGeometry.setAttribute('position', bladeSource.getAttribute('position'));
  grassGeometry.instanceCount = 0;
  const grass = new Mesh(grassGeometry, grassMaterial);
  grass.frustumCulled = false;
  grass.name = 'grass';
  grass.visible = false;
  group.add(grass);

  let quality: DecorQuality = { density: 0, coarseOnly: true, grass: null };
  let lod: 0 | 1 = 1;
  let triangles = 0;
  // Last cull request, so an unchanged view costs nothing.
  const last = { cx0: -1, cx1: -1, cz0: -1, cz1: -1, lod: -1, version: -1 };
  let version = 0;

  function compact(state: KindState, cx0: number, cx1: number, cz0: number, cz1: number): void {
    const { placements } = state;
    const dst = state.attribute.array as Float32Array;
    let out = 0;
    for (let cz = cz0; cz <= cz1; cz++) {
      const from = placements.chunkStart[cz * set.chunks + cx0]!;
      const to = placements.chunkStart[cz * set.chunks + cx1 + 1]!;
      const src = placements.data;
      for (let k = from * PLACE_FLOATS; k < to * PLACE_FLOATS; k++) dst[out++] = src[k]!;
    }
    state.count = out / PLACE_FLOATS;
    state.attribute.clearUpdateRanges();
    state.attribute.addUpdateRange(0, out);
    state.attribute.needsUpdate = true;
  }

  return {
    group,
    setQuality(next) {
      quality = next;
      for (const state of states) {
        state.placements = thinPlacements(set.kinds[state.kind], set.chunks, next.density);
      }
      const g = next.grass;
      grass.visible = false;
      grassGeometry.instanceCount = g ? g.n * g.n : 0;
      version++;
    },
    setView(view) {
      const width = view.maxX - view.minX;
      const clampChunk = (v: number): number =>
        Math.max(0, Math.min(set.chunks - 1, Math.floor(v / CHUNK_METRES)));
      const cx0 = clampChunk(view.minX - CULL_PAD_X);
      const cx1 = clampChunk(view.maxX + CULL_PAD_X);
      const cz0 = clampChunk(view.minZ - CULL_ALLOWANCE);
      const cz1 = clampChunk(view.maxZ + CULL_ALLOWANCE);
      const nextLod: 0 | 1 = quality.coarseOnly || width > LOD1_VIEW_WIDTH ? 1 : 0;
      if (
        cx0 !== last.cx0 ||
        cx1 !== last.cx1 ||
        cz0 !== last.cz0 ||
        cz1 !== last.cz1 ||
        nextLod !== last.lod ||
        version !== last.version
      ) {
        last.cx0 = cx0;
        last.cx1 = cx1;
        last.cz0 = cz0;
        last.cz1 = cz1;
        last.lod = nextLod;
        last.version = version;
        lod = nextLod;
        triangles = 0;
        for (const state of states) {
          compact(state, cx0, cx1, cz0, cz1);
          for (let l = 0; l < 2; l++) {
            const on = l === lod && state.count > 0;
            state.meshes[l]!.visible = on;
            state.geometries[l]!.instanceCount = on ? state.count : 0;
          }
          triangles += state.count * state.triangles[lod]!;
        }
      }
      const g = quality.grass;
      const showGrass = g !== null && width <= GRASS_VIEW_WIDTH;
      grass.visible = showGrass;
      if (g && showGrass) {
        const side = g.n * g.spacing;
        const cx = (view.minX + view.maxX) / 2;
        const cz = (view.minZ + view.maxZ) / 2;
        const u = grassMaterial.uniforms;
        const originX = Math.round((cx - side / 2) / g.spacing) * g.spacing;
        const originZ = Math.round((cz - side / 2) / g.spacing) * g.spacing;
        (u['uWindow']!.value as { set(x: number, y: number, z: number, w: number): void }).set(
          originX,
          originZ,
          g.spacing,
          g.n,
        );
        (u['uCentre']!.value as { set(x: number, y: number): void }).set(cx, cz);
        u['uRadius']!.value = side / 2;
      }
    },
    triangles: () => triangles,
    dispose() {
      for (const state of states) {
        for (const g of state.geometries) g.dispose();
        state.material.dispose();
      }
      for (const m of Object.values(models)) {
        m.lod0.dispose();
        m.lod1.dispose();
      }
      grassGeometry.dispose();
      bladeSource.dispose();
      grassMaterial.dispose();
    },
  };
}
