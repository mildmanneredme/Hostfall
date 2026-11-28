import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS, effectivePixelRatio, isQualityName } from './quality';

describe('quality presets', () => {
  it('cap the pixel ratio at 1, 1.5 and 2 (performance doc section 4)', () => {
    expect(QUALITY_PRESETS.low.pixelRatioCap).toBe(1);
    expect(QUALITY_PRESETS.medium.pixelRatioCap).toBe(1.5);
    expect(QUALITY_PRESETS.high.pixelRatioCap).toBe(2);
  });

  it('use finer LOD thresholds as quality rises, with L0 off on Low', () => {
    expect(QUALITY_PRESETS.low.lod.l0).toBe(Number.POSITIVE_INFINITY);
    expect(QUALITY_PRESETS.high.lod.l1).toBeLessThan(QUALITY_PRESETS.medium.lod.l1);
    expect(QUALITY_PRESETS.high.lod.l2).toBeLessThan(QUALITY_PRESETS.medium.lod.l2);
  });

  it('gives Medium and High a sun shadow map (larger on High) and Low none', () => {
    expect(QUALITY_PRESETS.low.shadow).toBeNull();
    expect(QUALITY_PRESETS.medium.shadow!.size).toBe(2048);
    expect(QUALITY_PRESETS.high.shadow!.size).toBe(4096);
  });

  it('adds the post pass on Medium and High only, with more samples on High', () => {
    expect(QUALITY_PRESETS.low.post).toBeNull();
    expect(QUALITY_PRESETS.medium.post).not.toBeNull();
    expect(QUALITY_PRESETS.high.post!.samples).toBeGreaterThan(
      QUALITY_PRESETS.medium.post!.samples,
    );
  });

  it('recognises preset names', () => {
    expect(isQualityName('medium')).toBe(true);
    expect(isQualityName('ultra')).toBe(false);
    expect(isQualityName(null)).toBe(false);
  });
});

describe('effectivePixelRatio', () => {
  it('never exceeds the device ratio or the cap', () => {
    expect(effectivePixelRatio(3, QUALITY_PRESETS.medium)).toBe(1.5);
    expect(effectivePixelRatio(1, QUALITY_PRESETS.high)).toBe(1);
    expect(effectivePixelRatio(3, QUALITY_PRESETS.high, 1)).toBe(1);
  });

  it('ignores a nonsense device ratio or override', () => {
    expect(effectivePixelRatio(Number.NaN, QUALITY_PRESETS.high)).toBe(1);
    expect(effectivePixelRatio(3, QUALITY_PRESETS.low, -2)).toBe(1);
  });
});
