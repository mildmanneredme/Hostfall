import { DataTexture, DataUtils, HalfFloatType, NearestFilter, RGBAFormat } from 'three';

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
  /** Animated positions, `frameCount` frames of xyz per vertex, clips back to back. */
  readonly frames: Float32Array;
  readonly frameCount: number;
  readonly clips: readonly ClipInfo[];
}

/** Clip ids carried in the snapshot's animState byte. */
export const CLIP_IDLE = 0;
export const CLIP_WALK = 1;
export const CLIP_ATTACK = 2;
export const CLIP_DIE = 3;
export const CLIP_COUNT = 4;

/**
 * Packs the frames into an RGBA half-float texture: one texel per vertex per frame
 * (x = vertex index, y = frame), so the vertex shader reads a position with a single fetch.
 */
export function createVatTexture(asset: UnitAsset): DataTexture {
  const { vertexCount, frameCount } = asset;
  const texels = vertexCount * frameCount;
  const half = new Uint16Array(texels * 4);
  for (let i = 0; i < texels; i++) {
    half[i * 4] = DataUtils.toHalfFloat(asset.frames[i * 3] ?? 0);
    half[i * 4 + 1] = DataUtils.toHalfFloat(asset.frames[i * 3 + 1] ?? 0);
    half[i * 4 + 2] = DataUtils.toHalfFloat(asset.frames[i * 3 + 2] ?? 0);
    half[i * 4 + 3] = DataUtils.toHalfFloat(1);
  }
  const texture = new DataTexture(half, vertexCount, frameCount, RGBAFormat, HalfFloatType);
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
