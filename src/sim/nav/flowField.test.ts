import { describe, expect, it } from 'vitest';
import { CHOKE_POINTS } from '../../data/maps';
import { buildNavGrid } from './grid';
import {
  acquireField,
  createFlowFields,
  DIR_X,
  DIR_Z,
  FIELD_BUDGET,
  FIELD_GOAL,
  FIELD_NONE,
  FIELD_SLOTS,
  fieldDir,
  fieldState,
  FieldState,
  releaseField,
  stepFlowFields,
  type FlowFields,
} from './flowField';
import { createPathfinder } from './pathfinder';

const grid = buildNavGrid(CHOKE_POINTS);
const pf = createPathfinder(grid);
const N = grid.cells;
const cell = (xm: number, zm: number): number => Math.floor(zm / 2) * N + Math.floor(xm / 2);

function build(f: FlowFields, slot: number): number {
  let ticks = 0;
  while (fieldState(f, slot) === FieldState.Building && ticks < 500) {
    stepFlowFields(f, ticks);
    ticks++;
  }
  return ticks;
}

/** Follows the field from `from` to the goal; returns the steps taken or -1. */
function walk(f: FlowFields, slot: number, from: number, need: number): number {
  let c = from;
  for (let steps = 0; steps < 3000; steps++) {
    const d = fieldDir(f, slot, c);
    if (d === FIELD_GOAL) return steps;
    if (d === FIELD_NONE) return -1;
    const x = c % N;
    const z = (c - x) / N;
    const nx = x + DIR_X[d]!;
    const nz = z + DIR_Z[d]!;
    if (nx < 0 || nz < 0 || nx >= N || nz >= N) return -1;
    c = nz * N + nx;
    expect(
      pf.clearance[c],
      'field leads onto a cell too tight for the width class',
    ).toBeGreaterThanOrEqual(need);
  }
  return -1;
}

describe('flow fields', () => {
  it('every covered cell flows to the goal across the wall, through a gap', () => {
    const f = createFlowFields(pf);
    const goal = cell(668, 668);
    const slot = acquireField(f, goal, 2, cell(100, 100));
    expect(slot).toBeGreaterThanOrEqual(0);
    build(f, slot);
    expect(fieldState(f, slot)).toBe(FieldState.Ready);
    for (const [x, z] of [
      [100, 100],
      [40, 300],
      [700, 50],
      [384, 300],
      [300, 600],
    ] as const) {
      const steps = walk(f, slot, cell(x, z), 2);
      expect(steps, `from ${x},${z}`).toBeGreaterThan(0);
    }
  });

  it('stops early when the requesters are close, and reaches a far requester when asked', () => {
    const f = createFlowFields(pf);
    const near = acquireField(f, cell(100, 100), 2, cell(130, 130));
    build(f, near);
    const nearWork = f.totalExpanded;
    expect(nearWork).toBeLessThan(N * N * 0.1);
    const g = createFlowFields(pf);
    const far = acquireField(g, cell(100, 100), 2, cell(700, 700));
    build(g, far);
    expect(g.totalExpanded).toBeGreaterThan(nearWork * 5);
    expect(walk(g, far, cell(700, 700), 2)).toBeGreaterThan(0);
  });

  it('spends at most the budget each tick and spreads a big build over ticks', () => {
    const f = createFlowFields(pf);
    const slot = acquireField(f, cell(668, 668), 1, cell(100, 100));
    let worst = 0;
    let ticks = 0;
    while (fieldState(f, slot) === FieldState.Building && ticks < 500) {
      worst = Math.max(worst, stepFlowFields(f, ticks++));
    }
    expect(worst).toBeLessThanOrEqual(FIELD_BUDGET);
    expect(ticks).toBeGreaterThan(3);
  });

  it('shares a slot for the same goal and width, and keeps them apart otherwise', () => {
    const f = createFlowFields(pf);
    const a = acquireField(f, cell(200, 200), 2, cell(50, 50));
    const b = acquireField(f, cell(200, 200), 2, cell(60, 60));
    const c = acquireField(f, cell(200, 200), 1, cell(50, 50));
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    expect(f.refs[a]).toBe(2);
    releaseField(f, a);
    releaseField(f, b);
    expect(f.refs[a]).toBe(0);
    // Still cached after the last release: asking again reuses it without a new build.
    build(f, a);
    const again = acquireField(f, cell(200, 200), 2, cell(50, 50));
    expect(again).toBe(a);
    expect(fieldState(f, again)).toBe(FieldState.Ready);
  });

  it('evicts the oldest unreferenced field when the cache is full, never a held one', () => {
    const f = createFlowFields(pf);
    const slots: number[] = [];
    for (let i = 0; i < FIELD_SLOTS; i++) {
      slots.push(acquireField(f, cell(100 + i * 40, 400), 2, cell(100 + i * 40, 420)));
      build(f, slots[i]!);
      f.clock = i; // distinct ages
    }
    expect(acquireField(f, cell(700, 700), 2, cell(690, 690))).toBe(-1); // all held
    releaseField(f, slots[3]!);
    releaseField(f, slots[5]!);
    f.lastUsed[3] = 1;
    f.lastUsed[5] = 9;
    const slot = acquireField(f, cell(700, 700), 2, cell(690, 690));
    expect(slot).toBe(slots[3]);
  });

  it('a goal on blocked ground fails and is freed once released', () => {
    const f = createFlowFields(pf);
    const slot = acquireField(f, cell(100, 384), 2, cell(50, 50)); // inside the wall
    build(f, slot);
    expect(fieldState(f, slot)).toBe(FieldState.Failed);
    releaseField(f, slot);
    expect(fieldState(f, slot)).toBe(FieldState.Free);
  });

  it('is deterministic', () => {
    const run = (): Uint8Array => {
      const f = createFlowFields(pf);
      const slot = acquireField(f, cell(400, 600), 2, cell(100, 100));
      build(f, slot);
      return f.dir.slice(slot * N * N, (slot + 1) * N * N);
    };
    expect(run()).toEqual(run());
  });
});
