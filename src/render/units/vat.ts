import {
  DataArrayTexture,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

/** One animation clip inside a unit's vertex animation texture. */
export interface ClipInfo {
  readonly name: string;
  /** First texture row (frame) of the clip. */
  readonly start: number;
  readonly frames: number;
  readonly fps: number;
  /** Looping clips wrap; others hold their last frame. */
  readonly loop: boolean;
}

/**
 * A unit ready for the instanced renderer: a rest mesh plus per-frame vertex positions.
 * Placeholder recipes produce this today (`placeholder.ts`); the production pipeline
 * (`tools/bake-units`, M12) emits the same shape from glTF, so swapping art replaces data,
 * not code.
 */
export interface UnitAsset {
  readonly vertexCount: number;
  /** Rest pose positions, xyz per vertex. */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  /** Authored sRGB albedo per vertex, rgb. */
  readonly colours: Float32Array;
  /**
   * Per vertex, two floats: the team mask (0 keeps the colour, 1 is fully the owner's team
   * colour) and the material class ({@link MATERIAL_CLOTH} to {@link MATERIAL_GLOW}).
   */
  readonly surf: Float32Array;
  /** Animated positions, `frameCount` frames of xyz per vertex, clips back to back. */
  readonly frames: Float32Array;
  /** Animated unit normals, same layout as `frames`, so animated limbs and falls light correctly. */
  readonly frameNormals: Float32Array;
  readonly frameCount: number;
  readonly clips: readonly ClipInfo[];
  /**
   * Optional detail mapping, three floats per vertex: u and v in tile units (the atlas repeats)
   * and the atlas layer, or a negative layer for no detail. Only L0 meshes carry it.
   */
  readonly uvs?: Float32Array;
  readonly detail?: DetailAtlas;
}

/**
 * A stack of square RGBA8 detail tiles, layer after layer: normal xy (0.5 is flat), ambient
 * occlusion, and an albedo multiplier (0.5 leaves the colour unchanged). Shared by a unit's parts.
 */
export interface DetailAtlas {
  readonly size: number;
  readonly layers: number;
  readonly data: Uint8Array;
}

/** Material classes carried per vertex; the unit shaders turn them into roughness, metalness and glow. */
export const MATERIAL_CLOTH = 0;
export const MATERIAL_METAL = 1;
export const MATERIAL_GLAZE = 2;
export const MATERIAL_GLOW = 3;

/** Clip ids carried in the snapshot's animState byte. */
export const CLIP_IDLE = 0;
export const CLIP_WALK = 1;
export const CLIP_ATTACK = 2;
export const CLIP_DIE = 3;
export const CLIP_COUNT = 4;

/**
 * Packs the frames into an RGBA half-float texture: one texel per vertex per frame
 * (x = vertex index). Rows alternate: row `2 * frame` holds the position and row
 * `2 * frame + 1` the normal, so the vertex shader reads each with a single fetch.
 */
export function createVatTexture(asset: UnitAsset): DataTexture {
  const { vertexCount, frameCount } = asset;
  const rows = frameCount * 2;
  const half = new Uint16Array(vertexCount * rows * 4);
  for (let frame = 0; frame < frameCount; frame++) {
    for (let v = 0; v < vertexCount; v++) {
      const src = (frame * vertexCount + v) * 3;
      const pos = (2 * frame * vertexCount + v) * 4;
      const nrm = ((2 * frame + 1) * vertexCount + v) * 4;
      for (let c = 0; c < 3; c++) {
        half[pos + c] = DataUtils.toHalfFloat(asset.frames[src + c] ?? 0);
        half[nrm + c] = DataUtils.toHalfFloat(asset.frameNormals[src + c] ?? 0);
      }
      half[pos + 3] = DataUtils.toHalfFloat(1);
      half[nrm + 3] = DataUtils.toHalfFloat(1);
    }
  }
  const texture = new DataTexture(half, vertexCount, rows, RGBAFormat, HalfFloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Clip table for the shader, one vec4 per clip id: (first frame, frame count, fps, loop 0 or 1).
 * Clips are looked up by id, so an asset must provide at least {@link CLIP_COUNT} clips in
 * the order idle, walk, attack, die.
 */
export function clipTable(asset: UnitAsset): Float32Array {
  const table = new Float32Array(CLIP_COUNT * 4);
  for (let id = 0; id < CLIP_COUNT; id++) {
    const clip = asset.clips[id];
    if (!clip) throw new Error(`Unit asset is missing clip ${id}`);
    table[id * 4] = clip.start;
    table[id * 4 + 1] = clip.frames;
    table[id * 4 + 2] = clip.fps;
    table[id * 4 + 3] = clip.loop ? 1 : 0;
  }
  return table;
}

/** Uploads a detail atlas as a repeating, mipmapped 2D array texture (no shimmer at distance). */
export function createDetailTexture(atlas: DetailAtlas): DataArrayTexture {
  const texture = new DataArrayTexture(atlas.data, atlas.size, atlas.size, atlas.layers);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
