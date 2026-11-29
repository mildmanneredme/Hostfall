import { describe, expect, it } from 'vitest';
import { planFold, samePlan } from './foldLayout';

const left = { x: 0, y: 0, width: 540, height: 720 };
const right = { x: 580, y: 0, width: 540, height: 720 };
const top = { x: 0, y: 0, width: 720, height: 400 };
const bottom = { x: 0, y: 440, width: 720, height: 400 };

describe('planFold', () => {
  it('is a single surface with no segments, one segment, or garbage', () => {
    expect(planFold(null).layout).toBe('single');
    expect(planFold(undefined).layout).toBe('single');
    expect(planFold([]).layout).toBe('single');
    expect(planFold([left]).layout).toBe('single');
    expect(planFold([left, { ...right, width: 0 }]).layout).toBe('single');
    expect(planFold([left, { ...right, x: Number.NaN }]).layout).toBe('single');
    expect(planFold([left, right, right]).layout).toBe('single');
  });

  it('spans a vertical hinge: battlefield left, controls right, hinge gap untouched', () => {
    const plan = planFold([left, right]);
    expect(plan.layout).toBe('spanned');
    expect(plan.stage).toEqual(left);
    expect(plan.overlay).toEqual(right);
    // Nothing is placed between the segments.
    expect((plan.stage?.x ?? 0) + (plan.stage?.width ?? 0)).toBeLessThanOrEqual(right.x);
  });

  it('stacks for tabletop: battlefield on top, controls below', () => {
    const plan = planFold([top, bottom]);
    expect(plan.layout).toBe('tabletop');
    expect(plan.stage).toEqual(top);
    expect(plan.overlay).toEqual(bottom);
  });

  it('treats overlapping or diagonal segments as a single surface', () => {
    expect(planFold([left, { ...right, x: 300 }]).layout).toBe('single');
    expect(planFold([left, { ...right, y: 100 }]).layout).toBe('single');
  });

  it('samePlan compares by value', () => {
    expect(samePlan(planFold([left, right]), planFold([{ ...left }, { ...right }]))).toBe(true);
    expect(samePlan(planFold([left, right]), planFold([top, bottom]))).toBe(false);
    expect(samePlan(planFold(null), planFold([left]))).toBe(true);
  });
});
