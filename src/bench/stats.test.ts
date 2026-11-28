import { describe, expect, it } from 'vitest';
import { Running, Samples } from './stats';

describe('Samples', () => {
  it('summarises mean, nearest-rank percentiles and max', () => {
    const s = new Samples(200);
    for (let i = 1; i <= 100; i++) s.push(i);
    const d = s.summarize();
    expect(d.count).toBe(100);
    expect(d.mean).toBe(50.5);
    expect(d.p50).toBe(50);
    expect(d.p95).toBe(95);
    expect(d.p99).toBe(99);
    expect(d.max).toBe(100);
  });

  it('sorts numerically, not as text', () => {
    const s = new Samples(4);
    for (const v of [9, 10, 100, 2]) s.push(v);
    expect(s.summarize().max).toBe(100);
    expect(s.summarize().p50).toBe(9);
  });

  it('drops samples past capacity and says how many', () => {
    const s = new Samples(2);
    s.push(1);
    s.push(2);
    s.push(3);
    expect(s.count).toBe(2);
    expect(s.dropped).toBe(1);
  });

  it('summarises an empty store as zeros', () => {
    expect(new Samples(3).summarize()).toEqual({
      count: 0,
      mean: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      max: 0,
    });
  });
});

describe('Running', () => {
  it('tracks mean and maximum', () => {
    const r = new Running();
    for (const v of [4, 8, 6]) r.push(v);
    expect(r.mean).toBe(6);
    expect(r.max).toBe(8);
    expect(r.count).toBe(3);
  });
});
