import { describe, expect, it } from 'vitest';
import { CellClass, type MapDef } from '../../data/maps';
import { CommandType } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { hashWorld } from '../core/hash';
import { createSim, stepSim, type Sim } from '../core/tick';
import { createSquad, NONE } from '../core/world';
import { Formation, SPACING } from './formation';
import { buildNavGrid } from './grid';
import { createMovement, placeSquad, registerMovement, type Movement } from './movement';

const Q = 256;

/** 96 x 96 cells (192 m). A wall across the middle with one 12 m gap at x 140..152. */
const GAP_MAP: MapDef = {
  id: 'gap',
  name: 'Gap',
  cells: 96,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [],
  features: [
    { kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: 90, x1: 140, z1: 100 },
    { kind: CellClass.Blocked, shape: 'rect', x0: 152, z0: 90, x1: 192, z1: 100 },
  ],
  starts: [],
  wellsprings: [],
};

interface Rig {
  sim: Sim;
  mv: Movement;
  squad: number;
}

function rig(formation: number, count = 100, seed = 1): Rig {
  const mapQ = GAP_MAP.cells * GAP_MAP.cellM * Q;
  const sim = createSim({ seed, mapX: mapQ, mapZ: mapQ });
  const mv = createMovement(buildNavGrid(GAP_MAP), 2000);
  registerMovement(sim, mv);
  const squad = createSquad(sim.world, {
    owner: 0,
    unitType: 0,
    count,
    hp: 100,
    x: 40 * Q,
    z: 40 * Q,
    facing: 0,
    formation,
    stance: 0,
  });
  placeSquad(sim.world, mv, squad);
  return { sim, mv, squad };
}

function order(r: Rig, x: number, z: number): void {
  expect(giveOrder(r.sim.world, r.squad, CommandType.Move, x * Q, z * Q, 0xffff, false)).toBe(true);
}

/** Width of the squad across its facing, in metres. */
function lateralWidth(r: Rig): number {
  const w = r.sim.world;
  const q = w.squads;
  const h = ((q.facing[r.squad] as number) / 65536) * Math.PI * 2;
  const cx = q.centreX[r.squad] as number;
  const cz = q.centreZ[r.squad] as number;
  let lo = Infinity;
  let hi = -Infinity;
  const first = q.first[r.squad] as number;
  for (let i = first; i < first + (q.count[r.squad] as number); i++) {
    const lat =
      (((w.soldiers.posX[i] as number) - cx) * Math.cos(h) +
        ((w.soldiers.posZ[i] as number) - cz) * Math.sin(h)) /
      Q;
    lo = Math.min(lo, lat);
    hi = Math.max(hi, lat);
  }
  return hi - lo;
}

function anyBlocked(r: Rig): number {
  const w = r.sim.world;
  const g = r.mv.grid;
  let bad = 0;
  for (let i = 0; i < w.soldierCount; i++) {
    const cx = Math.floor((w.soldiers.posX[i] as number) / (g.cellM * Q));
    const cz = Math.floor((w.soldiers.posZ[i] as number) / (g.cellM * Q));
    if (g.cost[cz * g.cells + cx] === 255) bad++;
  }
  return bad;
}

describe('squad movement through a choke', () => {
  it('narrows in the gap, re-forms after it, and never enters impassable cells', () => {
    const r = rig(Formation.Line);
    const open = lateralWidth(r);
    expect(open).toBeGreaterThan(35); // 25 across at 1.8 m
    order(r, 40, 160);
    let narrowest = Infinity;
    let blocked = 0;
    let arrivedAt = -1;
    for (let t = 0; t < 1200; t++) {
      stepSim(r.sim);
      blocked += anyBlocked(r);
      const q = r.sim.world.squads;
      const z = (q.centreZ[r.squad] as number) / Q;
      if (z > 88 && z < 102) narrowest = Math.min(narrowest, lateralWidth(r));
      if (arrivedAt < 0 && q.orderLen[r.squad] === 0) arrivedAt = t;
    }
    expect(blocked).toBe(0);
    expect(arrivedAt).toBeGreaterThan(0);
    // 12 m gap, 10 m of free width: five soldiers abreast at most (about 7 m across).
    expect(narrowest).toBeLessThan(12);
    // After a settling period in open ground the line is back to full width.
    expect(lateralWidth(r)).toBeGreaterThan(35);
    const q = r.sim.world.squads;
    expect(q.centreX[r.squad]).toBe(40 * Q);
    expect(q.centreZ[r.squad]).toBe(160 * Q);
    expect(q.pathHandle[r.squad]).toBe(NONE);
  });

  it('is deterministic', () => {
    const run = (): number[] => {
      const r = rig(Formation.Wedge, 60);
      order(r, 150, 150);
      const hashes: number[] = [];
      for (let t = 0; t < 600; t++) {
        stepSim(r.sim);
        if (t % 50 === 0) hashes.push(hashWorld(r.sim.world));
      }
      return hashes;
    };
    expect(run()).toEqual(run());
  });

  it('a Move order to a changed target re-paths', () => {
    const r = rig(Formation.Blob, 40);
    order(r, 40, 160);
    for (let t = 0; t < 30; t++) stepSim(r.sim);
    order(r, 160, 40);
    for (let t = 0; t < 800; t++) stepSim(r.sim);
    const q = r.sim.world.squads;
    expect(q.centreX[r.squad]).toBe(160 * Q);
    expect(q.centreZ[r.squad]).toBe(40 * Q);
  });

  it('an unreachable order is dropped instead of blocking the squad forever', () => {
    const sealed: MapDef = {
      ...GAP_MAP,
      features: [{ kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: 90, x1: 192, z1: 100 }],
    };
    const mapQ = sealed.cells * sealed.cellM * Q;
    const sim = createSim({ seed: 1, mapX: mapQ, mapZ: mapQ });
    const mv = createMovement(buildNavGrid(sealed), 2000);
    registerMovement(sim, mv);
    const squad = createSquad(sim.world, {
      owner: 0,
      unitType: 0,
      count: 20,
      hp: 100,
      x: 40 * Q,
      z: 40 * Q,
      facing: 0,
      formation: Formation.Line,
      stance: 0,
    });
    placeSquad(sim.world, mv, squad);
    // The goal snaps to ground on this side of the wall, so the squad walks there and stops.
    giveOrder(sim.world, squad, CommandType.Move, 40 * Q, 150 * Q, 0xffff, false);
    for (let t = 0; t < 400; t++) stepSim(sim);
    expect(sim.world.squads.orderLen[squad]).toBe(0);
    expect((sim.world.squads.centreZ[squad] as number) / Q).toBeLessThan(90);
  });

  it('all five formations place every soldier on distinct slots', () => {
    for (const f of [
      Formation.Line,
      Formation.Column,
      Formation.Wedge,
      Formation.Blob,
      Formation.Ring,
    ]) {
      const r = rig(f, 97);
      const w = r.sim.world;
      const seen = new Set<string>();
      for (let i = 0; i < w.soldierCount; i++) {
        seen.add(`${w.soldiers.posX[i]},${w.soldiers.posZ[i]}`);
      }
      expect(seen.size, `formation ${f}`).toBe(97);
      // And no two soldiers closer than a bit under the spacing.
      let minD = Infinity;
      for (let i = 0; i < w.soldierCount; i++) {
        for (let j = i + 1; j < w.soldierCount; j++) {
          minD = Math.min(
            minD,
            Math.hypot(
              (w.soldiers.posX[i] as number) - (w.soldiers.posX[j] as number),
              (w.soldiers.posZ[i] as number) - (w.soldiers.posZ[j] as number),
            ),
          );
        }
      }
      expect(minD, `formation ${f}`).toBeGreaterThan(SPACING * 0.7);
    }
  });
});
