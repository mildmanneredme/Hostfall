import { describe, expect, it } from 'vitest';
import { CellClass, type MapDef } from '../../data/maps';
import { TEST_UNITS, type UnitDef } from '../../data/units';
import { CommandType, Stance } from '../commands';
import { createSim, simHash, stepSim, submit } from '../core/tick';
import { createSquad } from '../core/world';
import { Formation } from '../nav/formation';
import { buildNavGrid } from '../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../nav/movement';
import { abilityBits, VOLLEY_RECHARGE, VOLLEY_WINDOW } from './abilities';
import { AbilityBit } from '../snapshot';
import { createCombat, registerCombat } from './targeting';
import { createUnitTable } from './units';

const Q = 256;
const base = (i: number): UnitDef => TEST_UNITS[i] as UnitDef;
const GUARD = 0;
const RIFLES = 1;
const MORTAR = 2;
const DEFS: UnitDef[] = [
  { ...base(GUARD), id: 'test.braceguard', abilities: ['test.brace'] },
  { ...base(RIFLES), id: 'test.volleyrifles', abilities: ['test.volley'] },
  { ...base(MORTAR), id: 'test.packmortar', abilities: ['test.deploy'] },
  { ...base(GUARD), id: 'test.plain' },
];
const PLAIN = 3;

const MAP: MapDef = {
  id: 'abilities',
  name: 'Abilities',
  cells: 100,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [],
  features: [{ kind: CellClass.Cover, shape: 'circle', x: 5, z: 5, r: 1 }],
  starts: [],
  wellsprings: [],
};

function rig() {
  const mapQ = MAP.cells * MAP.cellM * Q;
  const sim = createSim({ seed: 5, mapX: mapQ, mapZ: mapQ });
  const mv = createMovement(buildNavGrid(MAP), 4000);
  registerMovement(sim, mv);
  const combat = createCombat(createUnitTable(DEFS), mv);
  registerCombat(sim, combat);
  const add = (
    owner: number,
    unit: number,
    xm: number,
    zm: number,
    stance: number,
    count = 12,
    formation: number = Formation.Line,
  ): number => {
    const def = DEFS[unit] as UnitDef;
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
  };
  return { sim, combat, add };
}
type Rig = ReturnType<typeof rig>;

const run = (r: Rig, ticks: number): void => {
  for (let i = 0; i < ticks; i++) stepSim(r.sim);
};
const ability = (r: Rig, player: number, ids: number[], slot = 0): void => {
  submit(r.sim, {
    tick: r.sim.world.tick + 2,
    playerId: player,
    type: CommandType.Ability,
    squadIds: ids,
    x: 0,
    z: 0,
    arg: slot,
    flags: 0,
  });
};
const move = (r: Rig, id: number, xm: number, zm: number): void => {
  submit(r.sim, {
    tick: r.sim.world.tick + 2,
    playerId: 1,
    type: CommandType.Move,
    squadIds: [id],
    x: xm * Q,
    z: zm * Q,
    arg: 0xffff,
    flags: 0,
  });
};

describe('abilityBits', () => {
  it('shows braced, packed, volley loaded and volley ready', () => {
    const r = rig();
    const g = r.add(1, 0, 100, 100, Stance.Passive, 20);
    const v = r.add(1, 1, 120, 100, Stance.Passive, 12);
    const m = r.add(1, 2, 140, 100, Stance.Passive, 4);
    const bits = (id: number, type: number): number =>
      abilityBits(r.combat, r.sim.world.tick, id, type);
    expect(bits(g, 0)).toBe(0);
    expect(bits(v, 1)).toBe(AbilityBit.VolleyReady);
    ability(r, 1, [g, v, m]);
    run(r, 5);
    expect(bits(g, 0)).toBe(AbilityBit.Braced);
    expect(bits(v, 1)).toBe(AbilityBit.VolleyLoaded);
    expect(bits(m, 2)).toBe(AbilityBit.Packed);
    run(r, VOLLEY_RECHARGE + 5);
    expect(bits(v, 1) & AbilityBit.VolleyReady).toBe(AbilityBit.VolleyReady);
  });
});

describe('Brace', () => {
  it('holds a squad in place; a second use lets it go', () => {
    const r = rig();
    const g = r.add(1, 0, 100, 100, Stance.Passive, 20);
    ability(r, 1, [g]);
    run(r, 5);
    expect(r.combat.braced[g]).toBe(1);
    const z0 = r.sim.world.squads.centreZ[g] as number;
    move(r, g, 100, 60);
    run(r, 80);
    expect(Math.abs((r.sim.world.squads.centreZ[g] as number) - z0)).toBeLessThan(2 * Q);
    ability(r, 1, [g]);
    run(r, 100);
    expect(r.combat.braced[g]).toBe(0);
    expect(r.sim.world.squads.centreZ[g] as number).toBeLessThan(z0 - 4 * Q);
  });

  it('holds a Skirmish-stance squad too, including one switched to Skirmish after bracing', () => {
    const r = rig();
    const a = r.add(1, 0, 100, 100, Stance.Skirmish, 20);
    const b = r.add(1, 0, 140, 100, Stance.Passive, 20);
    ability(r, 1, [a, b]);
    run(r, 5);
    submit(r.sim, {
      tick: r.sim.world.tick + 2,
      playerId: 1,
      type: CommandType.Stance,
      squadIds: [b],
      x: 0,
      z: 0,
      arg: Stance.Skirmish,
      flags: 0,
    });
    run(r, 5);
    const za = r.sim.world.squads.centreZ[a] as number;
    const zb = r.sim.world.squads.centreZ[b] as number;
    move(r, a, 100, 60);
    move(r, b, 140, 60);
    run(r, 80);
    expect(Math.abs((r.sim.world.squads.centreZ[a] as number) - za)).toBeLessThan(2 * Q);
    expect(Math.abs((r.sim.world.squads.centreZ[b] as number) - zb)).toBeLessThan(2 * Q);
  });

  it('cuts frontal damage but not rear damage', () => {
    const lost = (braced: boolean, attackerZ: number): number => {
      const r = rig();
      const g = r.add(1, 0, 100, 100, Stance.Passive, 40);
      r.add(0, 1, 100, attackerZ, Stance.Hold, 24);
      if (braced) ability(r, 1, [g]);
      run(r, 80);
      return 40 - (r.sim.world.squads.count[g] as number);
    };
    // Squads face north (-z): z below 100 is the front, above is the rear.
    expect(lost(true, 85)).toBeLessThan(lost(false, 85));
    expect(lost(true, 115)).toBe(lost(false, 115));
  });
});

describe('Volley', () => {
  it('hits harder and shakes the target once, then recharges', () => {
    const outcome = (volley: boolean): { dead: number; morale: number } => {
      const r = rig();
      const v = r.add(1, 0, 100, 100, Stance.Passive, 40);
      const f = r.add(0, 1, 100, 85, Stance.Hold, 24);
      if (volley) ability(r, 0, [f]);
      run(r, 12);
      return {
        dead: 40 - (r.sim.world.squads.count[v] as number),
        morale: r.combat.moraleLost[v] as number,
      };
    };
    const plain = outcome(false);
    const loud = outcome(true);
    expect(loud.dead).toBeGreaterThanOrEqual(plain.dead);
    expect(loud.morale).toBeGreaterThan(plain.morale);
  });

  it('is refused while recharging, and a loaded volley expires unused', () => {
    const r = rig();
    const f = r.add(0, 1, 100, 100, Stance.Hold, 24);
    ability(r, 0, [f]);
    run(r, 4);
    expect(r.combat.volleyLoaded[f]).toBe(1);
    run(r, VOLLEY_WINDOW + 5);
    expect(r.combat.volleyLoaded[f]).toBe(0); // nobody to shoot
    ability(r, 0, [f]);
    run(r, 4);
    expect(r.combat.volleyLoaded[f]).toBe(0); // still recharging
    run(r, VOLLEY_RECHARGE);
    ability(r, 0, [f]);
    run(r, 4);
    expect(r.combat.volleyLoaded[f]).toBe(1);
  });
});

describe('Deploy', () => {
  it('a packed battery does not fire; unpacked it does', () => {
    const shelled = (pack: boolean): number => {
      const r = rig();
      const v = r.add(1, 0, 100, 100, Stance.Passive, 30);
      const m = r.add(0, 2, 100, 70, Stance.Hold, 6);
      if (pack) ability(r, 0, [m]);
      run(r, 400);
      return r.combat.lastHit[v] as number;
    };
    expect(shelled(true)).toBe(0);
    expect(shelled(false)).toBeGreaterThan(0);
  });
});

describe('Ability command', () => {
  it('ignores enemy squads, units without the ability and routed squads', () => {
    const r = rig();
    const mine = r.add(1, 0, 100, 100, Stance.Passive, 10);
    const plain = r.add(1, PLAIN, 110, 100, Stance.Passive, 10);
    const routed = r.add(1, 0, 120, 100, Stance.Passive, 10);
    r.combat.routed[routed] = 1;
    ability(r, 0, [mine]); // not player 0's squad
    ability(r, 1, [plain, routed]);
    ability(r, 1, [mine], 1); // no second ability
    run(r, 5);
    expect(r.combat.braced[mine]).toBe(0);
    expect(r.combat.braced[plain]).toBe(0);
    expect(r.combat.braced[routed]).toBe(0);
  });

  it('is deterministic', () => {
    const h = (): number => {
      const r = rig();
      const g = r.add(1, 0, 100, 100, Stance.Passive, 30);
      const f = r.add(0, 1, 100, 85, Stance.Hold, 24);
      ability(r, 1, [g]);
      ability(r, 0, [f]);
      run(r, 300);
      return simHash(r.sim);
    };
    expect(h()).toBe(h());
  });
});
