import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { buildPlaceholderUnit } from './placeholder';
import { CLIP_COUNT, CLIP_DIE, CLIP_IDLE, clipTable, createVatTexture } from './vat';

const asset = buildPlaceholderUnit({ scale: 1, width: 1, prop: 'rifle' });

describe('placeholder unit asset', () => {
  it('provides the four clips in snapshot order, back to back, within the frame budget', () => {
    expect(asset.clips.length).toBeGreaterThanOrEqual(CLIP_COUNT);
    let next = 0;
    for (const clip of asset.clips) {
      expect(clip.start).toBe(next);
      expect(clip.frames).toBeLessThanOrEqual(16); // docs/06 section 3
      next += clip.frames;
    }
    expect(asset.frameCount).toBe(next);
    expect(asset.clips[CLIP_IDLE]!.loop).toBe(true);
    expect(asset.clips[CLIP_DIE]!.loop).toBe(false);
  });

  it('keeps every frame finite and the vertex count consistent', () => {
    expect(asset.frames.length).toBe(asset.vertexCount * asset.frameCount * 3);
    expect(asset.positions.length).toBe(asset.vertexCount * 3);
    expect(asset.frames.every(Number.isFinite)).toBe(true);
    expect(Math.max(...asset.indices)).toBeLessThan(asset.vertexCount);
  });

  it('animates: the walk and die clips move vertices relative to the rest pose', () => {
    const diff = (frame: number): number => {
      let d = 0;
      for (let i = 0; i < asset.vertexCount * 3; i++) {
        d += Math.abs(asset.frames[frame * asset.vertexCount * 3 + i]! - asset.positions[i]!);
      }
      return d;
    };
    const lastDie = asset.clips[CLIP_DIE]!.start + asset.clips[CLIP_DIE]!.frames - 1;
    expect(diff(lastDie)).toBeGreaterThan(1);
    expect(diff(asset.clips[1]!.start + 4)).toBeGreaterThan(0.1);
  });
});

describe('animated normals', () => {
  it('stay unit length and match the rest normals at the first idle frame', () => {
    for (let i = 0; i < asset.frameCount * asset.vertexCount; i++) {
      const len = Math.hypot(
        asset.frameNormals[i * 3]!,
        asset.frameNormals[i * 3 + 1]!,
        asset.frameNormals[i * 3 + 2]!,
      );
      expect(len).toBeCloseTo(1, 5);
    }
    // Idle frame 0 has no swing (sin 0), so its normals are the rest normals.
    for (let i = 0; i < asset.vertexCount * 3; i++) {
      expect(asset.frameNormals[i]).toBeCloseTo(asset.normals[i]!, 5);
    }
  });

  it('turn with the body in the die clip: an upward-facing face ends up facing backwards', () => {
    const last = asset.clips[CLIP_DIE]!.start + asset.clips[CLIP_DIE]!.frames - 1;
    // The first vertex with an upward rest normal is on the torso (the first part), which does not swing.
    let v = -1;
    for (let i = 0; i < asset.vertexCount && v < 0; i++) if (asset.normals[i * 3 + 1] === 1) v = i;
    expect(v).toBeGreaterThanOrEqual(0);
    const o = (last * asset.vertexCount + v) * 3;
    // The body tipped 90 degrees backwards (+z): the top face now points along +z.
    expect(asset.frameNormals[o + 1]).toBeCloseTo(0, 1);
    expect(asset.frameNormals[o + 2]).toBeGreaterThan(0.9);
  });
});

describe('L1 placeholder asset', () => {
  const low = buildPlaceholderUnit({ scale: 1, width: 1, prop: 'rifle' }, 1);

  it('is a reduced mesh with the same clip layout', () => {
    expect(low.indices.length / 3).toBe(48);
    expect(asset.indices.length / 3).toBe(84);
    expect(low.clips).toEqual(asset.clips);
    expect(low.frames.length).toBe(low.vertexCount * low.frameCount * 3);
  });
});

describe('vertex animation texture', () => {
  it('stores position and normal rows per frame with x = vertex and y = 2 * frame (+ 1)', () => {
    const texture = createVatTexture(asset);
    expect(texture.image.width).toBe(asset.vertexCount);
    expect(texture.image.height).toBe(asset.frameCount * 2);
    const data = texture.image.data as Uint16Array;
    const frame = 5;
    const vertex = 7;
    const posTexel = (2 * frame * asset.vertexCount + vertex) * 4;
    const nrmTexel = ((2 * frame + 1) * asset.vertexCount + vertex) * 4;
    const src = (frame * asset.vertexCount + vertex) * 3;
    for (let c = 0; c < 3; c++) {
      expect(DataUtils.fromHalfFloat(data[posTexel + c]!)).toBeCloseTo(asset.frames[src + c]!, 2);
      expect(DataUtils.fromHalfFloat(data[nrmTexel + c]!)).toBeCloseTo(
        asset.frameNormals[src + c]!,
        2,
      );
    }
  });

  it('builds a clip table of (start, frames, fps, loop) per clip id', () => {
    const table = clipTable(asset);
    for (let id = 0; id < CLIP_COUNT; id++) {
      const clip = asset.clips[id]!;
      expect(Array.from(table.subarray(id * 4, id * 4 + 4))).toEqual([
        clip.start,
        clip.frames,
        clip.fps,
        clip.loop ? 1 : 0,
      ]);
    }
  });
});
