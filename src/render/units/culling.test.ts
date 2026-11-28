import { describe, expect, it } from 'vitest';
import { SquadBounds, createRect, expandRect, rectContains } from './culling';

const rect = (minX: number, maxX: number, minZ: number, maxZ: number) => ({
  minX,
  maxX,
  minZ,
  maxZ,
});

describe('SquadBounds', () => {
  it('tracks the bounding box, owner and strength of each squad', () => {
    const b = new SquadBounds();
    b.reset();
    b.add(3, 10, 20, 1);
    b.add(3, 14, 18, 1);
    b.add(3, 12, 25, 1);
    b.add(7, 100, 100, 0);
    expect(b.present).toBe(2);
    expect([b.minX[3], b.maxX[3], b.minZ[3], b.maxZ[3]]).toEqual([10, 14, 18, 25]);
    expect(b.count[3]).toBe(3);
    expect(b.owner[7]).toBe(0);
    expect(Array.from(b.active.subarray(0, 2))).toEqual([3, 7]);
  });

  it('reset forgets earlier squads without leaking their bounds', () => {
    const b = new SquadBounds();
    b.reset();
    b.add(3, 10, 10, 0);
    b.reset();
    expect(b.present).toBe(0);
    expect(b.visible(3, rect(0, 100, 0, 100))).toBe(false);
    b.add(3, 50, 50, 0);
    expect([b.minX[3], b.maxX[3], b.count[3]]).toEqual([50, 50, 1]);
  });

  it('culls squads outside the rectangle and keeps those touching it', () => {
    const b = new SquadBounds();
    b.reset();
    b.add(1, 0, 0, 0);
    b.add(1, 10, 10, 0);
    const view = rect(10, 50, 10, 50);
    expect(b.visible(1, view)).toBe(true); // touches at the corner
    expect(b.visible(1, rect(11, 50, 11, 50))).toBe(false);
    expect(b.visible(2, view)).toBe(false); // never seen
  });
});

describe('rect helpers', () => {
  it('expands on every side and tests containment', () => {
    const out = createRect();
    expandRect(rect(0, 10, 0, 20), 2, 3, out);
    expect(out).toEqual(rect(-2, 12, -3, 23));
    expect(rectContains(out, rect(0, 10, 0, 20))).toBe(true);
    expect(rectContains(rect(0, 10, 0, 20), out)).toBe(false);
  });
});
