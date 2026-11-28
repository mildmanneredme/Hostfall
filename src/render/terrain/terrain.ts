import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  RedFormat,
  type ShaderMaterial,
} from 'three';
import type { Look } from '../look/look';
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
  dispose(): void;
}

/** Flat grid of `cells x cells` quads from (x0, z0), `step` metres apart. Height is added in the shader. */
function createChunkGeometry(x0: number, z0: number, cells: number, step: number): BufferGeometry {
  const verts = cells + 1;
  const positions = new Float32Array(verts * verts * 3);
  let p = 0;
  for (let j = 0; j < verts; j++) {
    for (let i = 0; i < verts; i++) {
      positions[p++] = x0 + i * step;
      positions[p++] = 0;
      positions[p++] = z0 + j * step;
    }
  }
  const indices = new Uint32Array(cells * cells * 6);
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
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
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

/** Builds the terrain: a 2 x 2 grid of chunk meshes sharing one splat material. */
export function createTerrain(field: HeightField, look: Look): Terrain {
  const size = fieldSize(field);
  const heightTexture = createHeightTexture(field);
  const material: ShaderMaterial = createTerrainMaterial({
    look,
    heightTexture,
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
      const geometry = createChunkGeometry(cx * chunkSize, cz * chunkSize, cells, step);
      geometries.push(geometry);
      const mesh = new Mesh(geometry, material);
      // Heights are applied in the shader, so CPU bounds are flat; skip culling until
      // M1-T4 adds padded bounds (the whole terrain is 4 calls, and mostly on screen).
      mesh.frustumCulled = false;
      group.add(mesh);
    }
  }

  return {
    group,
    heightTexture,
    size,
    samples: field.samples,
    cellSize: field.cellSize,
    heightAt: (x, z) => sampleHeight(field, x, z),
    dispose() {
      for (const g of geometries) g.dispose();
      material.dispose();
      heightTexture.dispose();
    },
  };
}
