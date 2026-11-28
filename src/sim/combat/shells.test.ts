import { describe, expect, it } from 'vitest';
import { type MapDef } from '../../data/maps';
import { TEST_UNITS } from '../../data/units';
import { Stance } from '../commands';
import { hashWorld } from '../core/hash';
import { createSim, stepSim, type Sim } from '../core/tick';
import { checkWorld, createSquad } from '../core/world';
import { Formation } from '../nav/formation';
import { buildHeightGrid } from '../nav/heights';
import { buildNavGrid } from '../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../nav/movement';
import { createCombat, registerCombat, type Combat } from './targeting';
import { createUnitTable } from './units';

const Q = 256;
const GUARD = 0;
const MORTAR = 2;
const MORTAR_DEF = TEST_UNITS[MORTAR]!.weapon;

const MAP: MapDef = {
  id: 'shl',
  name: 'Dmg',
  cells: 100,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [],
  features: [],
  starts: [],
  wellsprings: [],
};

interface Rig {
  sim: Sim;
  combat: Combat;
  add(owner: number, unit: number, xm: number, zm: number, stance: number, count?: number): number;
}

function rig(): Rig {
  const mapQ = MAP.cells * MAP.cellM * Q;
  const sim = createSim({ seed: 5, mapX: mapQ, mapZ: mapQ });
  const mv = createMovement(buildNavGrid(MAP), 4000);
  registerMovement(sim, mv);
  const combat = createCombat(createUnitTable(TEST_UNITS), mv, buildHeightGrid(MAP));
  registerCombat(sim, combat);
  return {
    sim,
    combat,
    add(owner, unit, xm, zm, stance, count = 12) {
      const id = createSquad(sim.world, {
        owner,
        unitType: unit,
        count,
        hp: TEST_UNITS[unit]!.hp,
        x: xm * Q,
        z: zm * Q,
        facing: 0,
        formation: Formation.Line,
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

const hpOf = (r: Rig, id: number): number => {
  const q = r.sim.world.squads;
  if (q.alive[id] === 0) return 0;
  let t = 0;
  for (let i = 0; i < (q.count[id] as number); i++)
    t += r.sim.world.soldiers.hp[(q.first[id] as number) + i] as number;
  return t;
};
const shellsInFlight = (r: Rig): number => r.sim.world.shells.alive.reduce((a, b) => a + b, 0);

describe('shells', () => {
  it('artillery fires only after its deploy time, and the shell lands after its flight time', () => {
    const r = rig();
    r.add(0, MORTAR, 60, 100, Stance.Hold, 6);
    const victim = r.add(1, GUARD, 90, 100, Stance.Passive, 6);
    const full = hpOf(r, victim);
    let firedAt = -1;
    let hitAt = -1;
    for (let t = 1; t <= 120 && hitAt < 0; t++) {
      stepSim(r.sim);
      if (firedAt < 0 && shellsInFlight(r) > 0) firedAt = t;
      if (hpOf(r, victim) < full) hitAt = t;
    }
    expect(firedAt).toBeGreaterThanOrEqual(MORTAR_DEF.deployTicks!);
    expect(hitAt).toBeGreaterThan(firedAt);
    expect(hitAt - firedAt).toBeLessThanOrEqual(MORTAR_DEF.flightTicks! + 1);
    expect(hitAt - firedAt).toBeGreaterThanOrEqual(MORTAR_DEF.flightTicks! - 1);
  });

  it('cannot fire inside its minimum range', () => {
    const r = rig();
    r.add(0, MORTAR, 60, 100, Stance.Hold, 6);
    const near = r.add(1, GUARD, 66, 100, Stance.Passive, 6); // 6 m, minimum is 12 m
    const full = hpOf(r, near);
    run(r, 200);
    expect(shellsInFlight(r)).toBe(0);
    expect(hpOf(r, near)).toBe(full);
  });

  it('hurts friends inside the blast and spares anyone outside it', () => {
    const r = rig();
    r.add(0, MORTAR, 60, 100, Stance.Hold, 6);
    const enemy = r.add(1, GUARD, 90, 100, Stance.Passive, 6);
    const friend = r.add(0, GUARD, 90, 101, Stance.Passive, 6);
    const far = r.add(0, GUARD, 90, 125, Stance.Passive, 6); // 25 m away, well outside 3 m
    const e0 = hpOf(r, enemy);
    const f0 = hpOf(r, friend);
    const x0 = hpOf(r, far);
    run(r, 120);
    expect(hpOf(r, enemy)).toBeLessThan(e0);
    expect(hpOf(r, friend)).toBeLessThan(f0);
    expect(hpOf(r, far)).toBe(x0);
    expect(checkWorld(r.sim.world)).toBeNull();
  });

  it('kills gradually and keeps the world consistent', () => {
    const r = rig();
    r.add(0, MORTAR, 60, 100, Stance.Hold, 6);
    const victim = r.add(1, GUARD, 90, 100, Stance.Passive, 6);
    run(r, 60);
    expect(hpOf(r, victim)).toBeGreaterThan(0);
    run(r, 1500);
    expect(r.sim.world.squads.alive[victim]).toBe(0);
    expect(checkWorld(r.sim.world)).toBeNull();
  });

  it('is deterministic', () => {
    const build = (): number => {
      const r = rig();
      r.add(0, MORTAR, 60, 100, Stance.Hold, 6);
      r.add(1, GUARD, 90, 100, Stance.Passive, 6);
      r.add(0, GUARD, 90, 101, Stance.Passive, 6);
      run(r, 300);
      return hashWorld(r.sim.world);
    };
    expect(build()).toBe(build());
  });
});
