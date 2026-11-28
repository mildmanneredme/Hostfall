import { describe, expect, it } from 'vitest';
import { CellClass, CHOKE_POINTS, type MapDef } from '../../data/maps';
import { CommandType } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { hashWorld } from '../core/hash';
import { createSim, stepSim, type Sim } from '../core/tick';
import { createSquad, destroySquad } from '../core/world';
import { FIELD_SLOTS } from './flowField';
import { buildNavGrid } from './grid';
import {
  createMovement,
  FLOW_MIN_SQUADS,
  placeSquad,
  registerMovement,
  type Movement,
} from './movement';
import { PATH_SLOTS } from './pathfinder';

const Q = 256;
const grid = buildNavGrid(CHOKE_POINTS);

interface Rig {
  sim: Sim;
  mv: Movement;
  ids: number[];
}

/** `n` squads of `size` soldiers in a grid in the north half of the choke map. */
function rig(n: number, size: number, seed = 1): Rig {
  const mapQ = CHOKE_POINTS.cells * CHOKE_POINTS.cellM * Q;
  const sim = createSim({ seed, mapX: mapQ, mapZ: mapQ });
  const mv = createMovement(grid, 16384);
  registerMovement(sim, mv);
  const ids: number[] = [];
  const cols = Math.ceil(Math.sqrt(n * 2));
  for (let i = 0; i < n; i++) {
    const x = 50 + (i % cols) * 32;
    const z = 40 + Math.floor(i / cols) * 32;
    const id = createSquad(sim.world, {
      owner: 0,
      unitType: 0,
      count: size,
      hp: 100,
      x: x * Q,
      z: z * Q,
      facing: 0,
      formation: i % 5,
      stance: 0,
    });
    expect(id).toBeGreaterThanOrEqual(0);
    placeSquad(sim.world, mv, id);
    ids.push(id);
  }
  return { sim, mv, ids };
}

function orderAll(r: Rig, x: number, z: number): void {
  for (const id of r.ids) giveOrder(r.sim.world, id, CommandType.Move, x * Q, z * Q, 0xffff, false);
}

function allDone(r: Rig): boolean {
  return r.ids.every((id) => r.sim.world.squads.orderLen[id] === 0);
}

function minGap(r: Rig): number {
  let min = Infinity;
  const q = r.sim.world.squads;
  for (let a = 0; a < r.ids.length; a++) {
    for (let b = a + 1; b < r.ids.length; b++) {
      const i = r.ids[a] as number;
      const j = r.ids[b] as number;
      min = Math.min(
        min,
        Math.hypot(
          ((q.centreX[i] as number) - (q.centreX[j] as number)) / Q,
          ((q.centreZ[i] as number) - (q.centreZ[j] as number)) / Q,
        ),
      );
    }
  }
  return min;
}

describe('group orders and flow fields', () => {
  it('100 squads ordered to one point arrive without stacking, on one shared field', () => {
    const r = rig(100, 20);
    orderAll(r, 384, 640);
    let ticks = 0;
    while (!allDone(r) && ticks < 6000) {
      stepSim(r.sim);
      ticks++;
    }
    expect(allDone(r), `still moving after ${ticks} ticks`).toBe(true);
    // Squads of one group keep apart at the destination (goal spacing is 28 m).
    expect(minGap(r)).toBeGreaterThan(14);
    // One field served the whole group; per-squad A* only did the short last stretch.
    expect(r.mv.flow.totalExpanded).toBeGreaterThan(0);
    expect(r.mv.pathfinder.totalExpanded).toBeLessThan(150_000);
    // Everything was given back.
    expect(r.mv.pathfinder.freeCount).toBe(PATH_SLOTS);
    for (let s = 0; s < FIELD_SLOTS; s++) expect(r.mv.flow.refs[s]).toBe(0);
  });

  it('fewer than six squads use their own paths, six or more share a field', () => {
    const few = rig(FLOW_MIN_SQUADS - 1, 10);
    orderAll(few, 384, 640);
    for (let t = 0; t < 400; t++) stepSim(few.sim);
    expect(few.mv.flow.totalExpanded).toBe(0);
    expect(few.mv.pathfinder.totalExpanded).toBeGreaterThan(0);

    const many = rig(FLOW_MIN_SQUADS, 10);
    orderAll(many, 384, 640);
    for (let t = 0; t < 400; t++) stepSim(many.sim);
    expect(many.mv.flow.totalExpanded).toBeGreaterThan(0);
  });

  it('keeps each squad its offset from the group centre', () => {
    const r = rig(7, 10);
    orderAll(r, 384, 640);
    stepSim(r.sim);
    const q = r.sim.world.squads;
    // The 7 squads start in a 4-wide grid 32 m apart; goals keep that arrangement (spread
    // only pushes apart squads closer than 28 m).
    const a = r.ids[0] as number;
    const b = r.ids[1] as number;
    const startDx = (q.centreX[b] as number) - (q.centreX[a] as number);
    const goalDx = (r.mv.goalX[b] as number) - (r.mv.goalX[a] as number);
    expect(Math.abs(goalDx - startDx)).toBeLessThan(2 * Q);
  });

  it('a squad destroyed mid-trip gives back its path and field', () => {
    const r = rig(8, 10);
    orderAll(r, 384, 640);
    for (let t = 0; t < 60; t++) stepSim(r.sim);
    for (const id of r.ids) destroySquad(r.sim.world, id);
    stepSim(r.sim);
    expect(r.mv.pathfinder.freeCount).toBe(PATH_SLOTS);
    for (let s = 0; s < FIELD_SLOTS; s++) expect(r.mv.flow.refs[s]).toBe(0);
  });

  it('re-targeting a moving group releases the previous field of every member', () => {
    const r = rig(8, 10);
    orderAll(r, 384, 640);
    for (let t = 0; t < 30; t++) stepSim(r.sim);
    orderAll(r, 200, 600);
    for (let t = 0; t < 30; t++) stepSim(r.sim);
    for (const id of r.ids) destroySquad(r.sim.world, id);
    stepSim(r.sim);
    for (let s = 0; s < FIELD_SLOTS; s++) expect(r.mv.flow.refs[s]).toBe(0);
    expect(r.mv.pathfinder.freeCount).toBe(PATH_SLOTS);
  });

  it('a group following a field round a corner keeps the clearance a squad needs', () => {
    // A 160 m map with a blocked block in the middle; six squads go from the south-west corner
    // to the north-east, so the field turns round the block.
    const block: MapDef = {
      id: 'block',
      name: 'Block',
      cells: 80,
      cellM: 2,
      seed: 1,
      noiseM: 0,
      hills: [],
      features: [{ kind: CellClass.Blocked, shape: 'rect', x0: 40, z0: 40, x1: 100, z1: 100 }],
      starts: [],
      wellsprings: [],
    };
    const mapQ = block.cells * block.cellM * Q;
    const sim = createSim({ seed: 1, mapX: mapQ, mapZ: mapQ });
    const mv = createMovement(buildNavGrid(block), 2000);
    registerMovement(sim, mv);
    const ids: number[] = [];
    for (let i = 0; i < FLOW_MIN_SQUADS; i++) {
      const id = createSquad(sim.world, {
        owner: 0,
        unitType: 0,
        count: 6,
        hp: 100,
        x: (12 + (i % 3) * 14) * Q,
        z: (120 + Math.floor(i / 3) * 14) * Q,
        facing: 0,
        formation: 3,
        stance: 0,
      });
      placeSquad(sim.world, mv, id);
      ids.push(id);
    }
    for (const id of ids)
      giveOrder(sim.world, id, CommandType.Move, 130 * Q, 10 * Q, 0xffff, false);
    const n = block.cells;
    const q = sim.world.squads;
    let worst = 255;
    for (let t = 0; t < 1500; t++) {
      stepSim(sim);
      for (const id of ids) {
        const cx = Math.floor((q.centreX[id] as number) / (block.cellM * Q));
        const cz = Math.floor((q.centreZ[id] as number) / (block.cellM * Q));
        worst = Math.min(worst, mv.pathfinder.clearance[cz * n + cx] as number);
      }
    }
    expect(worst).toBeGreaterThanOrEqual(2); // SQUAD_NEED
  });

  it('is deterministic for a group', () => {
    const run = (): number[] => {
      const r = rig(12, 10);
      orderAll(r, 384, 640);
      const out: number[] = [];
      for (let t = 0; t < 700; t++) {
        stepSim(r.sim);
        if (t % 50 === 0) out.push(hashWorld(r.sim.world));
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});
