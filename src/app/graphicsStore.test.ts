import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPHICS, GRAPHICS_KEY, loadGraphics, saveGraphics } from './graphicsStore';

function memory(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(GRAPHICS_KEY, initial);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('graphicsStore', () => {
  it('defaults when nothing is stored or storage is missing', () => {
    expect(loadGraphics(memory())).toEqual(DEFAULT_GRAPHICS);
    expect(loadGraphics(undefined)).toEqual(DEFAULT_GRAPHICS);
  });
  it('round-trips a choice', () => {
    const s = memory();
    saveGraphics({ quality: 'high', fps60: true }, s);
    expect(loadGraphics(s)).toEqual({ quality: 'high', fps60: true });
  });
  it('ignores junk', () => {
    expect(loadGraphics(memory('{"quality":"ultra","fps60":"yes"}'))).toEqual(DEFAULT_GRAPHICS);
    expect(loadGraphics(memory('not json'))).toEqual(DEFAULT_GRAPHICS);
    expect(loadGraphics(memory('null'))).toEqual(DEFAULT_GRAPHICS);
  });
  it('survives a throwing storage', () => {
    const bad = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadGraphics(bad)).toEqual(DEFAULT_GRAPHICS);
    expect(() => saveGraphics({ quality: 'low', fps60: false }, bad)).not.toThrow();
  });
});
