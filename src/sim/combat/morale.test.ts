import { describe, expect, it } from 'vitest';
import { CellClass, type MapDef } from '../../data/maps';
import { TEST_UNITS, type UnitDef } from '../../data/units';
import { CommandType, Stance } from '../commands';
import { giveOrder } from '../core/commandQueue';
import { createSim, simHash, stepSim, submit, type Sim } from '../core/tick';
import { createSquad, NONE } from '../core/world';
import { Formation } from '../nav/formation';
import { buildNavGrid } from '../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../nav/movement';
import { Arc, arcOf } from './damage';
import { MORALE_MAX, moraleHit, RALLY_AT, RALLY_QUIET } from './morale';
import { createCombat, registerCombat, type Combat } from './targeting';
import { createUnitTable } from './units';

const Q = 256;
const GUARD = 0;
const RIFLES = 1;
const MORTAR = 2;
const BANNER = TEST_UNITS.length;
const banner: UnitDef = {
  ...(TEST_UNITS[GUARD] as UnitDef),
  id: 'test.banner',
  unarmed: true,
  officer: true,
};

const MAP: MapDef = {
  id: 'morale',
  name: 'Morale',
  cells: 100,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [],
  features: [{ kind: CellClass.Cover, shape: 'circle', x: 5, z: 5, r: 1 }],
  starts: [],
  wellsprings: [],
};

interface Rig {
  sim: Sim;
  combat: Combat;
  add(
    owner: number,
    unit: number,
    xm: number,
    zm: number,
    stance: number,
    count?: number,
    formation?: number,
  ): number;
}

function rig(): Rig {
  const mapQ = MAP.cells * MAP.cellM * Q;
  const sim = createSim({ seed: 5, mapX: mapQ, mapZ: mapQ });
  const mv = createMovement(buildNavGrid(MAP), 4000);
  registerMovement(sim, mv);
  const combat = createCombat(createUnitTable([...TEST_UNITS, banner]), mv);
  registerCombat(sim, combat);
  return {
    sim,
    combat,
    add(owner, unit, xm, zm, stance, count = 12, formation = Formation.Line) {
      const def = unit === BANNER ? banner : (TEST_UNITS[unit] as UnitDef);
      const id = createSquad(sim.world, {
        owner,
        unitType: unit,
        count,
        hp: def.hp,
        x: xm * Q,
        z: zm * Q,
        facing: 0,
        formation,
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

/** Ticks until `id` routs, or the limit. Squads face north (-z): z above 100 is behind. */
function ticksToRout(attackerZ: number): number {
  const r = rig();
  const v = r.add(1, GUARD, 100, 100, Stance.Passive, 40);
  r.add(0, RIFLES, 100, attackerZ, Stance.Hold, 24);
  for (let t = 1; t <= 1200; t++) {
    stepSim(r.sim);
    if (r.combat.routed[v] === 1) return t;
  }
  return 9999;
}

describe('morale', () => {
  it('a rear attack routs a squad faster than a frontal one', () => {
    const front = ticksToRout(88);
    const rear = ticksToRout(112);
    expect(front).toBeLessThan(9999);
    expect(rear).toBeLessThan(front);
  });

  it('squads in a battle line lose morale more slowly than a lone squad', () => {
    const lossAfter = (withNeighbour: boolean): number => {
      const r = rig();
      const v = r.add(1, GUARD, 100, 100, Stance.Passive, 30);
      if (withNeighbour) {
        const n = r.add(1, GUARD, 130, 100, Stance.Passive, 30);
        run(r, 12);
        expect(r.combat.battle[v]).toBe(1);
        expect(r.combat.battle[n]).toBe(1);
      }
      r.add(0, RIFLES, 100, 85, Stance.Hold, 12);
      run(r, 120);
      return r.combat.moraleLost[v] as number;
    };
    const lone = lossAfter(false);
    const lined = lossAfter(true);
    expect(lone).toBeGreaterThan(0);
    expect(lined).toBeLessThan(lone);
  });

  it('a battle line covers its flanks; a lone squad does not', () => {
    const r = rig();
    const a = r.add(1, GUARD, 100, 100, Stance.Passive, 30);
    r.add(1, GUARD, 130, 100, Stance.Passive, 30);
    const lone = r.add(1, GUARD, 100, 160, Stance.Passive, 30);
    run(r, 12);
    expect(r.combat.battle[a]).toBe(1);
    expect(r.combat.battle[lone]).toBe(0);
  });

  it('a Square has no flank or rear; Column and Square fight at reduced strength', () => {
    for (const bearing of [0, 16_384, 32_768, 49_152]) {
      expect(arcOf(0, bearing, Formation.Ring)).toBe(Arc.Front);
    }
    expect(arcOf(0, 32_768, Formation.Line)).toBe(Arc.Rear);
    const damageDone = (formation: number): number => {
      const r = rig();
      const v = r.add(1, GUARD, 100, 100, Stance.Passive, 40);
      r.add(0, RIFLES, 100, 85, Stance.Hold, 24, formation);
      run(r, 60);
      return 40 - (r.sim.world.squads.count[v] as number);
    };
    const line = damageDone(Formation.Line);
    expect(damageDone(Formation.Column)).toBeLessThan(line);
    expect(damageDone(Formation.Ring)).toBeLessThan(damageDone(Formation.Column));
  });

  it('a Square loses far less morale to a rear attack than a Line does', () => {
    const lossFrom = (formation: number): number => {
      const r = rig();
      const v = r.add(1, GUARD, 100, 100, Stance.Passive, 30, formation);
      r.add(0, RIFLES, 100, 112, Stance.Hold, 12);
      run(r, 60);
      return r.combat.moraleLost[v] as number;
    };
    expect(lossFrom(Formation.Ring)).toBeLessThan(lossFrom(Formation.Line) * 0.75);
  });

  it('a routed squad drops its target, ignores orders and runs away from the enemy', () => {
    const r = rig();
    const v = r.add(1, GUARD, 100, 100, Stance.Aggressive, 30);
    const e = r.add(0, RIFLES, 100, 85, Stance.Hold, 12);
    run(r, 5);
    r.combat.moraleLost[v] = MORALE_MAX - 1;
    for (let t = 0; t < 200 && r.combat.routed[v] === 0; t++) stepSim(r.sim);
    expect(r.combat.routed[v]).toBe(1);
    expect(r.sim.world.squads.target[v]).toBe(NONE);
    const z0 = r.sim.world.squads.centreZ[v] as number;
    submit(r.sim, {
      tick: r.sim.world.tick + 2,
      playerId: 1,
      type: CommandType.Move,
      squadIds: [v],
      x: 100 * Q,
      z: 20 * Q,
      arg: 0,
      flags: 0,
    });
    run(r, 100);
    expect(r.sim.world.squads.centreZ[v] as number).toBeGreaterThan(z0);
    expect(r.sim.world.squads.alive[e]).toBe(1);
  });

  const routedAt = (r: Rig, id: number): void => {
    r.combat.routed[id] = 1;
    r.combat.moraleLost[id] = MORALE_MAX;
    r.combat.lastHit[id] = r.sim.world.tick;
  };

  it('a routed squad rallies at 40 Morale once it has been left alone', () => {
    const r = rig();
    const v = r.add(1, GUARD, 100, 100, Stance.Passive, 20);
    routedAt(r, v);
    run(r, RALLY_QUIET - 20);
    expect(r.combat.routed[v]).toBe(1);
    run(r, 60);
    expect(r.combat.routed[v]).toBe(0);
    expect(r.combat.moraleLost[v]).toBeLessThanOrEqual(RALLY_AT);
    expect(r.combat.moraleLost[v]).toBeGreaterThan(RALLY_AT - 100);
  });

  it('out of supply a routed squad does not rally, unless an officer is with it', () => {
    const stuck = rig();
    const a = stuck.add(1, GUARD, 100, 100, Stance.Passive, 20);
    routedAt(stuck, a);
    stuck.combat.unsupplied[a] = 1;
    run(stuck, 300);
    expect(stuck.combat.routed[a]).toBe(1);

    const led = rig();
    const b = led.add(1, GUARD, 100, 100, Stance.Passive, 20);
    const flag = led.add(1, BANNER, 104, 100, Stance.Passive, 1);
    routedAt(led, b);
    led.combat.unsupplied[b] = 1;
    run(led, 300);
    expect(led.combat.host[flag]).toBe(b);
    expect(led.combat.routed[b]).toBe(0);
  });

  it('an officer attaches to an idle squad nearby, follows it and softens morale loss', () => {
    const lossAfter = (officer: boolean): number => {
      const r = rig();
      const v = r.add(1, GUARD, 100, 100, Stance.Passive, 30);
      if (officer) {
        const flag = r.add(1, BANNER, 106, 100, Stance.Passive, 1);
        run(r, 12);
        expect(r.combat.host[flag]).toBe(v);
        expect(r.combat.escorted[v]).toBe(1);
      }
      r.add(0, RIFLES, 100, 85, Stance.Hold, 12);
      run(r, 120);
      return r.combat.moraleLost[v] as number;
    };
    expect(lossAfter(true)).toBeLessThan(lossAfter(false));
  });

  it('an order of its own sets an officer free', () => {
    const r = rig();
    const v = r.add(1, GUARD, 100, 100, Stance.Passive, 30);
    const flag = r.add(1, BANNER, 106, 100, Stance.Passive, 1);
    run(r, 12);
    expect(r.combat.host[flag]).toBe(v);
    giveOrder(r.sim.world, flag, CommandType.Move, 20 * Q, 20 * Q, 0, false);
    run(r, 20);
    expect(r.combat.host[flag]).toBe(NONE);
  });

  it('an officer never routs, however often it is hit', () => {
    const r = rig();
    const flag = r.add(1, BANNER, 100, 100, Stance.Passive, 1);
    for (let k = 0; k < 400; k++)
      moraleHit(r.sim.world, r.combat, flag, Arc.Rear, 1, 100 * Q, 80 * Q);
    expect(r.combat.routed[flag]).toBe(0);
    expect(r.combat.moraleLost[flag]).toBe(0);
  });

  it('a flank hit on a battle line costs what a frontal hit does', () => {
    const lossFromFlank = (withNeighbour: boolean): number => {
      const r = rig();
      const v = r.add(1, GUARD, 100, 100, Stance.Passive, 30);
      if (withNeighbour) r.add(1, GUARD, 130, 100, Stance.Passive, 30);
      run(r, 12);
      // Squads face north (-z); an attacker due east is on the flank.
      r.add(0, RIFLES, 125, 100, Stance.Hold, 12);
      run(r, 60);
      return r.combat.moraleLost[v] as number;
    };
    const lone = lossFromFlank(false);
    const lined = lossFromFlank(true);
    expect(lone).toBeGreaterThan(0);
    expect(lined).toBeLessThan(lone * 0.7);
  });

  it('shell fire shakes the squad it lands on', () => {
    const r = rig();
    const v = r.add(1, GUARD, 100, 100, Stance.Passive, 30);
    r.add(0, MORTAR, 100, 70, Stance.Hold, 6);
    run(r, 400);
    expect(r.combat.lastHit[v]).toBeGreaterThan(0);
    expect(r.combat.moraleLost[v]).toBeGreaterThan(0);
  });

  it('is deterministic', () => {
    const h = (): number => {
      const r = rig();
      r.add(1, GUARD, 100, 100, Stance.Passive, 30);
      r.add(1, GUARD, 130, 100, Stance.Passive, 30);
      r.add(1, BANNER, 106, 100, Stance.Passive, 1);
      r.add(0, RIFLES, 100, 85, Stance.Hold, 12);
      run(r, 300);
      return simHash(r.sim);
    };
    expect(h()).toBe(h());
  });
});
