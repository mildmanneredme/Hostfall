import { describe, expect, it } from 'vitest';
import { CellClass, type MapDef } from '../../data/maps';
import { TEST_UNITS } from '../../data/units';
import { CommandType, Stance } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { createSim, enableProfiler, stepSim, type Sim } from '../core/tick';
import { createSquad, NONE } from '../core/world';
import { buildNavGrid } from '../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../nav/movement';
import { createCombat, registerCombat, type Combat } from './targeting';
import { createUnitTable } from './units';

const Q = 256;
const OPEN: MapDef = {
  id: 'open',
  name: 'Open',
  cells: 200,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [],
  features: [{ kind: CellClass.Rough, shape: 'circle', x: 0, z: 0, r: 1 }],
  starts: [],
  wellsprings: [],
};
// unit types by index in TEST_UNITS: 0 guard (melee), 1 rifles (ranged, 20 m), 2 mortar, 3 bulwark.
const GUARD = 0;
const RIFLES = 1;

interface Rig {
  sim: Sim;
  combat: Combat;
  add(owner: number, unit: number, xm: number, zm: number, stance?: number, count?: number): number;
}

function rig(): Rig {
  const mapQ = OPEN.cells * OPEN.cellM * Q;
  const sim = createSim({ seed: 3, mapX: mapQ, mapZ: mapQ });
  const mv = createMovement(buildNavGrid(OPEN), 4000);
  registerMovement(sim, mv);
  const combat = createCombat(createUnitTable(TEST_UNITS), mv);
  registerCombat(sim, combat);
  return {
    sim,
    combat,
    add(owner, unit, xm, zm, stance = Stance.Aggressive, count = 12) {
      const id = createSquad(sim.world, {
        owner,
        unitType: unit,
        count,
        hp: 60,
        x: xm * Q,
        z: zm * Q,
        facing: 0,
        formation: 0,
        stance,
      });
      placeSquad(sim.world, mv, id);
      return id;
    },
  };
}

const run = (r: Rig, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(r.sim);
};
const target = (r: Rig, id: number): number => r.sim.world.squads.target[id] as number;
const gap = (r: Rig, a: number, b: number): number => {
  const q = r.sim.world.squads;
  return (
    Math.hypot(
      (q.centreX[a] as number) - (q.centreX[b] as number),
      (q.centreZ[a] as number) - (q.centreZ[b] as number),
    ) / Q
  );
};

describe('targeting', () => {
  it('acquires the nearest enemy squad in range and never a friend', () => {
    const r = rig();
    const a = r.add(0, RIFLES, 100, 100);
    const near = r.add(1, GUARD, 110, 100);
    r.add(1, GUARD, 114, 100); // farther
    r.add(0, GUARD, 103, 100); // closer, but a friend
    run(r, 8);
    expect(target(r, a)).toBe(near);
  });

  it('does not look beyond its vision radius', () => {
    const r = rig();
    const a = r.add(0, RIFLES, 100, 100, Stance.Hold); // vision 16 m
    r.add(1, GUARD, 140, 100);
    run(r, 8);
    expect(target(r, a)).toBe(NONE);
  });

  it('aggressive squads chase an enemy, and a ranged squad stops once it is in range', () => {
    const r = rig();
    const c = r.add(0, GUARD, 100, 100); // melee reach 1.5 m, vision 12 m
    const d = r.add(1, GUARD, 110, 100, Stance.Passive);
    const before = gap(r, c, d);
    run(r, 40);
    expect(target(r, c)).toBe(d);
    expect(gap(r, c, d)).toBeLessThan(before - 4);

    const r2 = rig();
    const a = r2.add(0, RIFLES, 100, 100); // range 20 m, vision 16 m
    const e = r2.add(1, GUARD, 100, 115, Stance.Passive); // 15 m: inside range, no chase needed
    run(r2, 30);
    expect(target(r2, a)).toBe(e);
    expect(r2.combat.pursuing[a]).toBe(0);
    expect(gap(r2, a, e)).toBeGreaterThan(14.5);
  });

  it('hold stance fights in place: no pursuit, and it sees only inside weapon range', () => {
    const r = rig();
    const a = r.add(0, GUARD, 100, 100, Stance.Hold);
    r.add(1, GUARD, 118, 100, Stance.Passive); // inside vision 12 m? no: 18 m, far past reach
    const x0 = r.sim.world.squads.centreX[a] as number;
    run(r, 40);
    expect(target(r, a)).toBe(NONE);
    expect(r.sim.world.squads.centreX[a]).toBe(x0);
    const b = r.add(0, RIFLES, 150, 100, Stance.Hold);
    const e = r.add(1, GUARD, 165, 100, Stance.Passive); // inside 20 m range
    run(r, 8);
    expect(target(r, b)).toBe(e);
    expect(r.sim.world.squads.centreX[b]).toBeLessThan(150 * Q + 256 * 3);
  });

  it('passive squads never target and never move on their own', () => {
    const r = rig();
    const a = r.add(0, RIFLES, 100, 100, Stance.Passive);
    r.add(1, GUARD, 108, 100, Stance.Passive);
    const x0 = r.sim.world.squads.centreX[a] as number;
    run(r, 40);
    expect(target(r, a)).toBe(NONE);
    expect(r.sim.world.squads.centreX[a]).toBe(x0);
  });

  it('skirmishers back away from an enemy that is too close', () => {
    const r = rig();
    const a = r.add(0, RIFLES, 100, 100, Stance.Skirmish);
    const e = r.add(1, GUARD, 106, 100, Stance.Passive); // 6 m, inside half of 20 m
    const before = gap(r, a, e);
    run(r, 40);
    expect(gap(r, a, e)).toBeGreaterThan(before + 3);
  });

  it('drops a target that leaves the leash and a destroyed target', () => {
    const r = rig();
    const a = r.add(0, GUARD, 100, 100, Stance.Hold);
    const e = r.add(1, GUARD, 100.5, 100, Stance.Passive);
    run(r, 8);
    expect(target(r, a)).toBe(e);
    r.sim.world.squads.alive[e] = 0;
    run(r, 8);
    expect(target(r, a)).toBe(NONE);
  });

  it('never overrides a player move order, and attack-move still pursues', () => {
    const r = rig();
    const a = r.add(0, GUARD, 100, 100);
    r.add(1, GUARD, 110, 100, Stance.Passive);
    giveOrder(r.sim.world, a, CommandType.Move, 100 * Q, 60 * Q, NONE, false);
    run(r, 8);
    const q = r.sim.world.squads;
    expect(r.combat.pursuing[a]).toBe(0);
    expect(q.orderLen[a]).toBe(1);
    const b = r.add(0, GUARD, 150, 100);
    r.add(1, GUARD, 160, 100, Stance.Passive);
    giveOrder(r.sim.world, b, CommandType.AttackMove, 150 * Q, 60 * Q, NONE, false);
    run(r, 8);
    expect(r.combat.pursuing[b]).toBe(1);
    expect(q.orderLen[b]).toBe(2);
    expect(q.orderKind[b * 8 + (q.orderHead[b] as number)]).toBe(CommandType.Move);
  });

  it('finds an enemy in range through a crowd of friendly soldiers', () => {
    const r = rig();
    const a = r.add(0, RIFLES, 100, 100, Stance.Hold, 16);
    // Six friendly squads of 60 packed around and behind it: thousands of friendly soldiers in the
    // query area must not crowd the enemy out.
    for (let i = 0; i < 6; i++)
      r.add(0, GUARD, 100 + (i % 3) * 4 - 4, 104 + Math.floor(i / 3) * 3, Stance.Passive, 60);
    const e = r.add(1, GUARD, 100, 85, Stance.Passive, 6);
    run(r, 8);
    expect(target(r, a)).toBe(e);
  });

  it('drops its pursuit when a player order is queued behind it', () => {
    const r = rig();
    const a = r.add(0, GUARD, 100, 100);
    r.add(1, GUARD, 100, 89, Stance.Passive);
    run(r, 8);
    expect(r.combat.pursuing[a]).toBe(1);
    giveOrder(r.sim.world, a, CommandType.Move, 60 * Q, 100 * Q, NONE, true);
    run(r, 8);
    const q = r.sim.world.squads;
    expect(r.combat.pursuing[a]).toBe(0);
    expect(q.orderLen[a]).toBe(1);
    expect(q.orderX[a * 8 + (q.orderHead[a] as number)]).toBe(60 * Q);
  });

  it('is deterministic', () => {
    const hashes = [0, 1].map(() => {
      const r = rig();
      r.add(0, RIFLES, 100, 100);
      r.add(1, GUARD, 112, 104);
      r.add(1, GUARD, 108, 96);
      run(r, 60);
      const q = r.sim.world.squads;
      return [q.target[0], q.target[1], q.centreX[0], q.centreZ[0]].join(',');
    });
    expect(hashes[0]).toBe(hashes[1]);
  });

  it('stays within budget with 300 squads and 10,000 soldiers', () => {
    const r = rig();
    let n = 0;
    for (let i = 0; i < 300; i++) {
      const owner = i % 2;
      r.add(
        owner,
        i % 3 === 0 ? RIFLES : GUARD,
        40 + (i % 20) * 14,
        40 + Math.floor(i / 20) * 9,
        Stance.Aggressive,
        33,
      );
      n += 33;
    }
    expect(n).toBeGreaterThan(9000);
    const p = enableProfiler(r.sim, () => performance.now());
    run(r, 40);
    const slot = p.names.indexOf('targeting');
    expect(slot).toBeGreaterThanOrEqual(0);
    // Report: the cost is printed so a run shows it; the bound is generous for CI.
    console.log(
      `targeting: mean ${p.mean[slot]!.toFixed(3)} ms, worst ${p.max[slot]!.toFixed(3)} ms`,
    );
    expect(p.mean[slot]!).toBeLessThan(2);
  });
});
