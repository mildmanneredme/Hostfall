import { describe, expect, it } from 'vitest';
import {
  createRng,
  rngBelow,
  rngChance,
  rngCopy,
  rngNext,
  rngRange,
  rngSeed,
  RNG_WORDS,
} from './rng';

describe('rng', () => {
  it('produces a fixed stream for a fixed seed (golden values)', () => {
    const r = createRng(12345);
    expect([rngNext(r), rngNext(r), rngNext(r), rngNext(r), rngNext(r)]).toEqual([
      1977310364, 4106765030, 1538400628, 2967644150, 3285158194,
    ]);
  });

  it('matches an independent sfc32 implementation for a long stream', () => {
    // Reference sfc32 (public domain, bryc) with the same SplitMix32 seeding.
    let v = 424242;
    const mix = (): number => {
      v = (v + 0x9e3779b9) | 0;
      let z = v;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };
    let a = mix();
    let b = mix();
    let c = mix();
    let d = 1;
    const ref = (): number => {
      let t = (a + b) | 0;
      t = (t + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      return t >>> 0;
    };
    for (let i = 0; i < 12; i++) ref();
    const r = createRng(424242);
    for (let i = 0; i < 5_000; i++) expect(rngNext(r)).toBe(ref());
  });

  it('the same seed repeats and different seeds differ', () => {
    const a = createRng(7);
    const b = createRng(7);
    const c = createRng(8);
    const sa = Array.from({ length: 50 }, () => rngNext(a));
    expect(Array.from({ length: 50 }, () => rngNext(b))).toEqual(sa);
    expect(Array.from({ length: 50 }, () => rngNext(c))).not.toEqual(sa);
  });

  it('seed 0 and adjacent seeds give well-mixed output', () => {
    for (const seed of [0, 1, 2, 0xffffffff]) {
      const r = createRng(seed);
      const first = Array.from({ length: 8 }, () => rngNext(r));
      expect(new Set(first).size).toBe(8);
    }
  });

  it('keeps its state in four words and restores from a copy', () => {
    const r = createRng(99);
    expect(r).toHaveLength(RNG_WORDS);
    for (let i = 0; i < 10; i++) rngNext(r);
    const saved = new Uint32Array(r);
    const expected = Array.from({ length: 20 }, () => rngNext(r));
    const restored = new Uint32Array(RNG_WORDS);
    rngCopy(restored, saved);
    expect(Array.from({ length: 20 }, () => rngNext(restored))).toEqual(expected);
    rngSeed(restored, 99);
    expect(Array.from(restored)).toEqual(Array.from(createRng(99)));
  });

  it('rngBelow stays in range and is roughly uniform', () => {
    const r = createRng(2024);
    const n = 10;
    const buckets = new Array<number>(n).fill(0);
    const draws = 100_000;
    for (let i = 0; i < draws; i++) {
      const v = rngBelow(r, n);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(n);
      buckets[v] = (buckets[v] as number) + 1;
    }
    for (const b of buckets) expect(Math.abs(b - draws / n)).toBeLessThan(draws / n / 10);
  });

  it('rngBelow(1) is always 0 and rngBelow accepts 2^32', () => {
    const r = createRng(1);
    for (let i = 0; i < 100; i++) expect(rngBelow(r, 1)).toBe(0);
    expect(rngBelow(r, 2 ** 32)).toBeLessThan(2 ** 32);
  });

  it('rngRange is inclusive at both ends', () => {
    const r = createRng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 2_000; i++) seen.add(rngRange(r, -2, 2));
    expect(Array.from(seen).sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  it('rngChance honours 0 and certainty and is close to the odds', () => {
    const r = createRng(3);
    for (let i = 0; i < 100; i++) {
      expect(rngChance(r, 0, 5)).toBe(false);
      expect(rngChance(r, 5, 5)).toBe(true);
    }
    let hits = 0;
    for (let i = 0; i < 40_000; i++) if (rngChance(r, 1, 4)) hits++;
    expect(Math.abs(hits - 10_000)).toBeLessThan(500);
  });
});
