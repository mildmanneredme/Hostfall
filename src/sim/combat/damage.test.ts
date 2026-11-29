import { describe, expect, it } from 'vitest';
import { CellClass, type MapDef } from '../../data/maps';
import { TEST_UNITS } from '../../data/units';
import { CommandType, Stance } from '../commands';
import { createSim, stepSim, type Sim } from '../core/tick';
import { giveOrder } from '../core/commandQueue';
import { checkWorld, createSquad } from '../core/world';
import { Formation } from '../nav/formation';
import { buildHeightGrid, heightAt } from '../nav/heights';
import { buildNavGrid } from '../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../nav/movement';
import {
  Arc,
  arcOf,
  attackDamage,
  COVER_RANGED_PCT,
  vetRank,
  VET_THRESHOLDS,
  type Mods,
} from './damage';
import { createCombat, registerCombat, type Combat } from './targeting';
import { ArmourId, createUnitTable, DamageTypeId } from './units';

const Q = 256;
const GUARD = 0;
const RIFLES = 1;
const BULWARK = 3;

const base: Mods = {
  damageType: DamageTypeId.pierce,
  armour: ArmourId.light,
  arc: Arc.Front,
  cover: false,
  highGround: false,
  rank: 0,
};

describe('attackDamage modifiers', () => {
  it('scales with contacts and weapon damage', () => {
    expect(attackDamage(10, 9, base)).toBe(90);
    expect(attackDamage(0, 9, base)).toBe(0);
    expect(attackDamage(1, 9, base)).toBe(9);
  });

  it.each([
    ['pierce', 'light', 100],
    ['pierce', 'plated', 50],
    ['pierce', 'massive', 25],
    ['crush', 'light', 75],
    ['crush', 'plated', 100],
    ['crush', 'massive', 75],
    ['burn', 'light', 125],
    ['burn', 'plated', 75],
    ['burn', 'massive', 100],
  ] as const)('damage type %s versus %s armour is %i%%', (type, armour, pct) => {
    const d = attackDamage(100, 10, {
      ...base,
      damageType: DamageTypeId[type],
      armour: ArmourId[armour],
    });
    expect(d).toBe(10 * pct);
  });

  it('arcs: flank +25%, rear +50%', () => {
    expect(attackDamage(100, 10, { ...base, arc: Arc.Flank })).toBe(1250);
    expect(attackDamage(100, 10, { ...base, arc: Arc.Rear })).toBe(1500);
  });

  it('cover cuts ranged damage by 40%, high ground adds 10%, each rank adds 5%', () => {
    expect(COVER_RANGED_PCT).toBe(60);
    expect(attackDamage(100, 10, { ...base, cover: true })).toBe(600);
    expect(attackDamage(100, 10, { ...base, highGround: true })).toBe(1100);
    for (let r = 0; r <= 3; r++) {
      expect(attackDamage(100, 10, { ...base, rank: r })).toBe(1000 + 50 * r);
    }
  });

  it('applies modifiers together and never rounds a hit down to nothing', () => {
    const all: Mods = {
      damageType: DamageTypeId.crush,
      armour: ArmourId.light,
      arc: Arc.Rear,
      cover: true,
      highGround: true,
      rank: 2,
    };
    // 1000 x 0.75 x 1.5 x 0.6 x 1.1 x 1.1 = 816.75 -> 816
    expect(attackDamage(100, 10, all)).toBe(816);
    expect(attackDamage(1, 1, { ...base, armour: ArmourId.massive })).toBe(1);
  });
});

describe('arcs', () => {
  const N = 0;
  it.each([
    [N, 0, Arc.Front],
    [N, 16_384, Arc.Front], // exactly on the front/flank edge
    [N, 16_385, Arc.Flank],
    [N, 49_152, Arc.Front], // 90 degrees the other way
    [N, 24_575, Arc.Flank],
    [N, 24_576, Arc.Rear],
    [N, 32_768, Arc.Rear],
    [N, 40_960, Arc.Rear],
  ] as const)('facing %i, attacker bearing %i is %i', (facing, bearing, arc) => {
    expect(arcOf(facing, bearing, Formation.Line)).toBe(arc);
  });

  it('ring and blob have no rear', () => {
    expect(arcOf(N, 32_768, Formation.Blob)).toBe(Arc.Flank);
    expect(arcOf(N, 32_768, Formation.Ring)).toBe(Arc.Front);
    expect(arcOf(N, 0, Formation.Blob)).toBe(Arc.Front);
  });
});

describe('veterancy ranks', () => {
  it('rank from damage dealt', () => {
    expect(vetRank(0)).toBe(0);
    expect(vetRank(VET_THRESHOLDS[1] - 1)).toBe(0);
    expect(vetRank(VET_THRESHOLDS[1])).toBe(1);
    expect(vetRank(VET_THRESHOLDS[2])).toBe(2);
    expect(vetRank(VET_THRESHOLDS[3])).toBe(3);
    expect(vetRank(1_000_000)).toBe(3);
  });
});

const MAP: MapDef = {
  id: 'dmg',
  name: 'Dmg',
  cells: 100,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [{ x: 60, z: 100, r: 30, h: 6 }],
  features: [{ kind: CellClass.Cover, shape: 'circle', x: 150, z: 100, r: 10 }],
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
const alive = (r: Rig, id: number): number =>
  r.sim.world.squads.alive[id] === 1 ? (r.sim.world.squads.count[id] as number) : 0;

describe('damage resolution', () => {
  it('kills soldiers gradually, destroys an emptied squad and keeps the world consistent', () => {
    const r = rig();
    r.add(0, RIFLES, 80, 100, Stance.Hold, 16);
    const victim = r.add(1, GUARD, 80, 88, Stance.Passive, 6);
    const start = alive(r, victim);
    run(r, 30);
    const mid = alive(r, victim);
    expect(mid).toBeLessThan(start);
    expect(mid).toBeGreaterThan(0); // gradual, not all at once
    run(r, 900);
    expect(alive(r, victim)).toBe(0);
    expect(r.sim.world.squads.alive[victim]).toBe(0);
    expect(r.combat.xp[victim]).toBe(0); // a recycled id starts clean
    expect(checkWorld(r.sim.world)).toBeNull();
  });

  it('a flanked squad loses measurably faster than one hit from the front', () => {
    const lost = (z: number): number => {
      const r = rig();
      r.add(0, RIFLES, 80, z, Stance.Hold, 16);
      const v = r.add(1, GUARD, 80, 100, Stance.Passive, 20);
      run(r, 120);
      return 20 - alive(r, v);
    };
    // The guard faces north (-z): an attacker at z 88 is in front, at z 112 behind it.
    const front = lost(88);
    const rear = lost(112);
    expect(front).toBeGreaterThan(0);
    expect(rear).toBeGreaterThan(front);
  });

  it('cover protects a squad from ranged fire but not from melee', () => {
    const ranged = (x: number): number => {
      const r = rig();
      r.add(0, RIFLES, x, 88, Stance.Hold, 16);
      const v = r.add(1, GUARD, x, 100, Stance.Passive, 20);
      run(r, 100);
      return 20 - alive(r, v);
    };
    // The cover zone is a circle of radius 10 m at x 150; x 80 is open ground.
    expect(ranged(150)).toBeLessThan(ranged(80));

    const melee = (x: number): number => {
      const r = rig();
      r.add(0, GUARD, x, 97, Stance.Hold, 16);
      const v = r.add(1, BULWARK, x, 100, Stance.Passive, 4);
      run(r, 100);
      return 4 - alive(r, v);
    };
    expect(melee(150)).toBe(melee(80));
  });

  it('high ground extends ranged reach by 20%', () => {
    const grid = buildHeightGrid(MAP);
    expect(heightAt(grid, 60 * Q, 100 * Q)).toBeGreaterThan(5 * Q);
    expect(heightAt(grid, 5 * Q, 5 * Q)).toBe(0);
    // Rifles reach 20 m. 23 m away is out of reach on the flat, but in reach from the hilltop.
    const hit = (x: number): number => {
      const r = rig();
      r.add(0, RIFLES, x, 100, Stance.Hold, 16);
      const v = r.add(1, GUARD, x, 77, Stance.Passive, 20); // 23 m north of the attackers
      run(r, 100);
      return 20 - alive(r, v);
    };
    expect(hit(120)).toBe(0); // level ground (the hill ends at x 90)
    expect(hit(60)).toBeGreaterThan(0); // on the hilltop
  });

  it('damage dealt earns veterancy ranks', () => {
    const r = rig();
    const a = r.add(0, RIFLES, 80, 88, Stance.Hold, 16);
    r.add(1, BULWARK, 80, 100, Stance.Passive, 4);
    expect(r.sim.world.squads.vet[a]).toBe(0);
    run(r, 400);
    expect(r.combat.xp[a]).toBeGreaterThan(VET_THRESHOLDS[1]);
    expect(r.sim.world.squads.vet[a]).toBeGreaterThanOrEqual(1);
  });

  it('a Retreat ordered during a fight overrides the combat halt at once', () => {
    const r = rig();
    const a = r.add(0, GUARD, 80, 100, Stance.Aggressive, 12);
    r.add(1, GUARD, 80, 98, Stance.Aggressive, 12);
    const q = r.sim.world.squads;
    // Fight until the first blows land and the halt is set.
    for (let t = 0; t < 200 && (r.combat.mv.haltUntil[a] as number) <= r.sim.world.tick; t++)
      stepSim(r.sim);
    expect(r.combat.mv.haltUntil[a]).toBeGreaterThan(r.sim.world.tick);
    const x0 = q.centreX[a] as number;
    const z0 = q.centreZ[a] as number;
    giveOrder(r.sim.world, a, CommandType.Retreat, 80 * Q, 140 * Q, 0xffff, false);
    run(r, 3);
    expect(
      Math.hypot((q.centreX[a] as number) - x0, (q.centreZ[a] as number) - z0),
    ).toBeGreaterThan(40);
  });

  it('is deterministic', () => {
    const final = (): number => {
      const r = rig();
      r.add(0, RIFLES, 80, 100, Stance.Aggressive, 16);
      r.add(1, GUARD, 80, 88, Stance.Aggressive, 16);
      run(r, 200);
      return r.sim.world.soldierCount * 1000 + r.combat.xp[0]!;
    };
    expect(final()).toBe(final());
  });
});
