import { describe, expect, it } from 'vitest';
import { LADDER, createGovernor, rungIndexFor, startRung } from './governor';

function run(g: ReturnType<typeof createGovernor>, ms: number, seconds: number) {
  const changes: ReturnType<typeof g.current>[] = [];
  for (let t = 0; t < seconds * 2; t++) {
    const c = g.sample(ms, 500);
    if (c) changes.push(c);
  }
  return changes;
}

describe('governor', () => {
  it('holds steady at target', () => {
    const g = createGovernor({ start: 0 });
    expect(run(g, 16.7, 60)).toEqual([]);
  });

  it('steps down after 2 s over target, not before', () => {
    const g = createGovernor({ start: 0 });
    expect(run(g, 30, 1.5)).toEqual([]);
    expect(run(g, 30, 1)).toHaveLength(1);
    expect(g.current().rung).toEqual(LADDER[1]);
  });

  it('walks down to the last rung, then asks for the 30 fps cap once', () => {
    const g = createGovernor({ start: 0 });
    const changes = run(g, 40, 60);
    expect(g.current().rung).toEqual(LADDER[LADDER.length - 1]);
    expect(g.current().capped30).toBe(true);
    expect(changes.filter((c) => c.capped30)).toHaveLength(1);
  });

  it('steps back up after 10 s of headroom', () => {
    const g = createGovernor({ start: 3 });
    expect(run(g, 14, 9)).toEqual([]);
    expect(run(g, 14, 2)).toHaveLength(1);
    expect(g.current().rung).toEqual(LADDER[2]);
  });

  it('does not flap: a rung that failed right after a step up is not retried', () => {
    const g = createGovernor({ start: 3 });
    run(g, 14, 11); // up to rung 2
    expect(g.current().rung).toEqual(LADDER[2]);
    run(g, 30, 3); // too heavy: back to rung 3
    expect(g.current().rung).toEqual(LADDER[3]);
    run(g, 14, 60);
    expect(g.current().rung).toEqual(LADDER[3]);
  });

  it('judges against 33 ms once capped', () => {
    const g = createGovernor({ start: 6, cap30: true });
    expect(run(g, 37, 30)).toEqual([]);
  });

  it('an initial cap choice stays under the governor: a desktop start can still fall back to 30 fps', () => {
    const g = createGovernor({ start: 6, cap30: false });
    run(g, 60, 30);
    expect(g.current().capped30).toBe(true);
  });

  it('a manual cap choice is never changed by the governor', () => {
    const g = createGovernor({ start: 6 });
    g.setCap30(false);
    run(g, 60, 30);
    expect(g.current().capped30).toBe(false);
  });

  it('picks a start rung from hints', () => {
    const base = { stored: null, coarsePointer: false, cores: 6, memoryGb: 8 };
    expect(startRung({ ...base, stored: 'high' })).toBe(rungIndexFor('high'));
    expect(startRung({ ...base, coarsePointer: true })).toBe(rungIndexFor('low'));
    expect(startRung({ ...base })).toBe(rungIndexFor('medium'));
    expect(startRung({ ...base, cores: 12 })).toBe(rungIndexFor('high'));
  });
});

describe('governor pin', () => {
  it('a pinned rung holds under any load and unpin resumes stepping', () => {
    const g = createGovernor({ start: 0 });
    g.pin(2);
    expect(run(g, 80, 30)).toEqual([]);
    expect(g.current().rung).toEqual(LADDER[2]);
    g.unpin();
    expect(run(g, 80, 3)).toHaveLength(1);
    expect(g.current().rung).toEqual(LADDER[3]);
  });
});

describe('governor as main.ts builds it', () => {
  it('a phone and a desktop both reach the 30 fps fallback under sustained load', () => {
    for (const coarse of [true, false]) {
      const g = createGovernor({
        start: startRung({ stored: null, coarsePointer: coarse, cores: 8, memoryGb: 8 }),
        cap30: coarse,
      });
      run(g, 60, 60);
      expect(g.current().capped30).toBe(true);
    }
  });
});
