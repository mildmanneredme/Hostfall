import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  RedFormat,
  UnsignedByteType,
  type ShaderMaterial,
} from 'three';
import { createCloudSea } from './cloudSea';
import { createDetailTexture } from './detailMaps';
import { createWater } from './water';
import type { Look } from '../look/look';
import type { MapDef } from '../../data/maps';
import { createTerrainMaterial } from '../materials/terrainMaterial';
import { fieldSize, type HeightField, sampleHeight } from './heightField';

/** Chunks per side. 2 x 2 keeps the whole terrain within 4 draw calls (M1-T1). */
const CHUNKS_PER_SIDE = 2;

/** Metres between mesh vertices; coarser than the heightmap, which is sampled per vertex. */
const MESH_CELL = 4;

export interface Terrain {
  /** Add to the scene. One mesh per chunk. */
  readonly group: Group;
  /** Height texture for other shaders (units sample it in M1-T2). */
  readonly heightTexture: DataTexture;
  readonly size: number;
  /** Heightmap samples per side and metres between them, for shaders that sample it. */
  readonly samples: number;
  readonly cellSize: number;
  /** CPU height lookup in metres. */
  heightAt(x: number, z: number): number;
  /** Tactical contour-line overlay strength: 0 is off (the default), 1 is full. */
  setContours(strength: number): void;
  dispose(): void;
}

/** Which sides of a chunk lie on the map border and get a cliff wall. */
interface ChunkEdges {
  readonly west: boolean;
  readonly east: boolean;
  readonly north: boolean;
  readonly south: boolean;
}

/**
 * Flat grid of `cells x cells` quads from (x0, z0), `step` metres apart. Height is added in the
 * shader. Sides on the map border add a wall (art doc 1.4, map edge): one strip of quads whose
 * vertices carry `position.y` = 0 at the ground and 1 at the foot, plus an outward `normal`.
 * The shader turns that into a cliff dropping to the cloud sea, so the walls cost no draw call.
 */
function createChunkGeometry(
  x0: number,
  z0: number,
  cells: number,
  step: number,
  edges: ChunkEdges,
): BufferGeometry {
  const verts = cells + 1;
  const wallSides: (readonly [number, number])[] = [];
  if (edges.west) wallSides.push([-1, 0]);
  if (edges.east) wallSides.push([1, 0]);
  if (edges.north) wallSides.push([0, -1]);
  if (edges.south) wallSides.push([0, 1]);
  const total = verts * verts + wallSides.length * verts * 2;
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  let p = 0;
  for (let j = 0; j < verts; j++) {
    for (let i = 0; i < verts; i++) {
      positions[p++] = x0 + i * step;
      positions[p++] = 0;
      positions[p++] = z0 + j * step;
    }
  }
  const indices = new Uint32Array(cells * cells * 6 + wallSides.length * cells * 6);
  let k = 0;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * verts + i;
      const b = a + 1;
      const c = a + verts;
      const d = c + 1;
      // Counter-clockwise seen from above (+y).
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = b;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = d;
    }
  }
  // Walls: for each border side, a row of top vertices then a row of foot vertices.
  let base = verts * verts;
  for (const [nx, nz] of wallSides) {
    const alongX = nz !== 0; // north and south walls run along x
    const fixed = alongX ? (nz < 0 ? z0 : z0 + cells * step) : nx < 0 ? x0 : x0 + cells * step;
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < verts; i++) {
        const v = base + row * verts + i;
        const along = (alongX ? x0 : z0) + i * step;
        positions[v * 3] = alongX ? along : fixed;
        positions[v * 3 + 1] = row; // 0 ground, 1 foot
        positions[v * 3 + 2] = alongX ? fixed : along;
        normals[v * 3] = nx;
        normals[v * 3 + 2] = nz;
      }
    }
    for (let i = 0; i < cells; i++) {
      const a = base + i; // top, here
      const b = base + i + 1; // top, next
      const c = base + verts + i; // foot, here
      const d = base + verts + i + 1; // foot, next
      // Wind so the face looks outward. With the foot below the top, (b - a) x (c - a) points
      // along +/- the wall's outward direction depending on the axis; pick by that sign.
      const outwardIsPositive = (alongX ? nz : nx) > 0;
      const flip = alongX ? !outwardIsPositive : outwardIsPositive;
      if (flip) {
        indices[k++] = a;
        indices[k++] = b;
        indices[k++] = c;
        indices[k++] = b;
        indices[k++] = d;
        indices[k++] = c;
      } else {
        indices[k++] = a;
        indices[k++] = c;
        indices[k++] = b;
        indices[k++] = b;
        indices[k++] = c;
        indices[k++] = d;
      }
    }
    base += verts * 2;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
}

function createHeightTexture(field: HeightField): DataTexture {
  const half = new Uint16Array(field.heights.length);
  for (let i = 0; i < half.length; i++) half[i] = DataUtils.toHalfFloat(field.heights[i] ?? 0);
  const texture = new DataTexture(half, field.samples, field.samples, RedFormat, HalfFloatType);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** One byte per nav cell holding its class (open, rough, blocked, cover), for the terrain shader. */
export function createFeatureMask(map: MapDef): DataTexture {
  const cells = map.cells;
  const data = new Uint8Array(cells * cells);
  for (const f of map.features) {
    for (let cz = 0; cz < cells; cz++) {
      for (let cx = 0; cx < cells; cx++) {
        if (featureCovers(f, cx, cz, map.cellM)) data[cz * cells + cx] = f.kind;
      }
    }
  }
  const texture = new DataTexture(data, cells, cells, RedFormat, UnsignedByteType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Same rule as the sim's nav grid (sim/nav/grid.ts); tests/ checks the two agree. */
export function featureCovers(
  f: MapDef['features'][number],
  cx: number,
  cz: number,
  cellM: number,
): boolean {
  const x2 = (2 * cx + 1) * cellM;
  const z2 = (2 * cz + 1) * cellM;
  if (f.shape === 'rect') return x2 >= 2 * f.x0 && x2 < 2 * f.x1 && z2 >= 2 * f.z0 && z2 < 2 * f.z1;
  const dx = x2 - 2 * f.x;
  const dz = z2 - 2 * f.z;
  return dx * dx + dz * dz <= 4 * f.r * f.r;
}

/** Builds the terrain: a 2 x 2 grid of chunk meshes sharing one splat material. */
export interface TerrainOptions {
  /** World y of a water plane over the map; omit for a dry map. */
  readonly waterLevel?: number;
}

export function createTerrain(
  field: HeightField,
  look: Look,
  map?: MapDef,
  options: TerrainOptions = {},
): Terrain {
  const size = fieldSize(field);
  const heightTexture = createHeightTexture(field);
  const maskTexture = map ? createFeatureMask(map) : undefined;
  const detail = createDetailTexture();
  const material: ShaderMaterial = createTerrainMaterial({
    look,
    detail,
    heightTexture,
    maskTexture,
    maskCells: map?.cells ?? 0,
    samples: field.samples,
    cellSize: field.cellSize,
  });

  const chunkSize = size / CHUNKS_PER_SIDE;
  const cells = Math.max(1, Math.round(chunkSize / MESH_CELL));
  const step = chunkSize / cells;

  const group = new Group();
  const geometries: BufferGeometry[] = [];
  for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++) {
    for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
      const geometry = createChunkGeometry(cx * chunkSize, cz * chunkSize, cells, step, {
        west: cx === 0,
        east: cx === CHUNKS_PER_SIDE - 1,
        north: cz === 0,
        south: cz === CHUNKS_PER_SIDE - 1,
      });
      geometries.push(geometry);
      const mesh = new Mesh(geometry, material);
      mesh.name = 'terrain-chunk';
      // Heights are applied in the shader, so CPU bounds are flat; skip culling until
      // M1-T4 adds padded bounds (the whole terrain is 4 calls, and mostly on screen).
      mesh.frustumCulled = false;
      group.add(mesh);
    }
  }

  // Cloud sea under the map (one draw call) and optional water over it (one more).
  const cloudSea = createCloudSea(size, look);
  cloudSea.mesh.name = 'cloud-sea';
  group.add(cloudSea.mesh);
  const water =
    options.waterLevel === undefined
      ? null
      : createWater({
          look,
          heightTexture,
          samples: field.samples,
          cellSize: field.cellSize,
          level: options.waterLevel,
        });
  if (water) {
    water.mesh.name = 'water';
    group.add(water.mesh);
  }

  return {
    group,
    heightTexture,
    size,
    samples: field.samples,
    cellSize: field.cellSize,
    heightAt: (x, z) => sampleHeight(field, x, z),
    setContours(strength) {
      material.uniforms['uContours']!.value = strength;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      cloudSea.dispose();
      water?.dispose();
      material.dispose();
      detail.dispose();
      heightTexture.dispose();
      maskTexture?.dispose();
    },
  };
}
