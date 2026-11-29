import { describe, expect, it } from 'vitest';
import { FLAG_FRESH, MAX_SOLDIERS } from '../snapshot';
import { createRng, rngBelow } from './rng';
import {
  addShell,
  addSoldiers,
  addStructure,
  checkWorld,
  clearFreshFlags,
  compactSoldiers,
  createSquad,
  createWorld,
  destroySquad,
  killSoldier,
  pushFx,
  MAX_FX_EVENTS,
  MAX_SHELLS,
  MAX_SQUAD_SOLDIERS,
  MAX_SQUADS,
  MAX_STRUCTURES,
  removeShell,
  removeStructure,
  type SquadSpec,
  type World,
} from './world';

function spec(count: number, over: Partial<SquadSpec> = {}): SquadSpec {
  return {
    owner: 0,
    unitType: 1,
    count,
    hp: 100,
    x: 256,
    z: 512,
    facing: 0,
    formation: 0,
    stance: 0,
    ...over,
  };
}

/** Tags every live soldier so a moved record can be recognised: posX = uid * 7 + 1. */
function tag(w: World): void {
  for (let i = 0; i < w.soldierCount; i++)
    w.soldiers.posX[i] = (w.soldiers.uid[i] as number) * 7 + 1;
}

function expectOk(w: World): void {
  expect(checkWorld(w)).toBeNull();
}

describe('world creation', () => {
  it('starts empty with every uid and squad id free', () => {
    const w = createWorld(1);
    expect(w.soldierCount).toBe(0);
    expect(w.freeUids.size).toBe(MAX_SOLDIERS);
    expect(w.freeSquads.size).toBe(MAX_SQUADS);
    expectOk(w);
  });
});

describe('createSquad', () => {
  it('appends soldiers contiguously and hands out uids in FIFO order', () => {
    const w = createWorld(1);
    const a = createSquad(w, spec(5));
    const b = createSquad(w, spec(3, { owner: 1, unitType: 2 }));
    expect([a, b]).toEqual([0, 1]);
    expect(w.squads.first[a]).toBe(0);
    expect(w.squads.count[a]).toBe(5);
    expect(w.squads.first[b]).toBe(5);
    expect(w.squads.count[b]).toBe(3);
    expect(Array.from(w.soldiers.uid.subarray(0, 8))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(w.squads.owner[b]).toBe(1);
    expect(w.squads.unitType[b]).toBe(2);
    expect(w.soldiers.squad[6]).toBe(b);
    expect(w.soldiers.slot[6]).toBe(1);
    expect(w.soldiers.hp[0]).toBe(100);
    expect(w.soldiers.posX[0]).toBe(256);
    expect((w.soldiers.flags[0] as number) & FLAG_FRESH).toBe(FLAG_FRESH);
    expectOk(w);
  });

  it('rejects empty and oversized squads and a full world', () => {
    const w = createWorld(1);
    expect(createSquad(w, spec(0))).toBe(-1);
    expect(createSquad(w, spec(MAX_SQUAD_SOLDIERS + 1))).toBe(-1);
    let made = 0;
    while (createSquad(w, spec(MAX_SQUAD_SOLDIERS)) >= 0) made++;
    expect(made).toBe(Math.floor(MAX_SOLDIERS / MAX_SQUAD_SOLDIERS));
    expectOk(w);
    // Fill the last few slots with a small squad, then nothing more fits.
    const rest = MAX_SOLDIERS - w.soldierCount;
    expect(createSquad(w, spec(rest))).toBeGreaterThanOrEqual(0);
    expect(createSquad(w, spec(1))).toBe(-1);
    expect(w.soldierCount).toBe(MAX_SOLDIERS);
    expectOk(w);
  });

  it('runs out of squad ids at 1,024', () => {
    const w = createWorld(1);
    for (let i = 0; i < MAX_SQUADS; i++) expect(createSquad(w, spec(1))).toBe(i);
    expect(createSquad(w, spec(1))).toBe(-1);
    expectOk(w);
  });

  it('fresh flags clear after a snapshot', () => {
    const w = createWorld(1);
    createSquad(w, spec(4));
    clearFreshFlags(w);
    for (let i = 0; i < 4; i++) expect((w.soldiers.flags[i] as number) & FLAG_FRESH).toBe(0);
  });
});

describe('killSoldier and compaction', () => {
  it('swaps the dead to the end of the range and keeps live soldiers contiguous', () => {
    const w = createWorld(1);
    const a = createSquad(w, spec(4));
    const b = createSquad(w, spec(3));
    tag(w);
    expect(killSoldier(w, 1)).toBe(true); // uid 1 dies; uid 3 takes index 1
    expect(w.squads.count[a]).toBe(3);
    expect(w.squads.dead[a]).toBe(1);
    expect(w.pendingDead).toBe(1);
    expect(Array.from(w.soldiers.uid.subarray(0, 3))).toEqual([0, 3, 2]);
    expectOk(w);
    compactSoldiers(w);
    expect(w.squads.first[b]).toBe(3);
    expect(w.squads.count[b]).toBe(3);
    expect(w.soldierCount).toBe(6);
    expect(w.pendingDead).toBe(0);
    // Every surviving soldier moved with its record.
    for (let i = 0; i < w.soldierCount; i++) {
      expect(w.soldiers.posX[i]).toBe((w.soldiers.uid[i] as number) * 7 + 1);
    }
    expectOk(w);
  });

  it('refuses a soldier that is already dead or out of range', () => {
    const w = createWorld(1);
    createSquad(w, spec(3));
    expect(killSoldier(w, 7)).toBe(false);
    expect(killSoldier(w, -1)).toBe(false);
    expect(killSoldier(w, 2)).toBe(true);
    expect(killSoldier(w, 2)).toBe(false); // now in the dead tail
    expect(w.pendingDead).toBe(1);
  });

  it('can empty a squad and leave it alive with no soldiers', () => {
    const w = createWorld(1);
    const a = createSquad(w, spec(2));
    const b = createSquad(w, spec(2));
    killSoldier(w, 0);
    killSoldier(w, 0);
    compactSoldiers(w);
    expect(w.squads.count[a]).toBe(0);
    expect(w.squads.alive[a]).toBe(1);
    expect(w.squads.first[b]).toBe(0);
    expectOk(w);
  });

  it('compaction with nothing dead does not touch anything', () => {
    const w = createWorld(1);
    createSquad(w, spec(5));
    const before = Array.from(w.soldiers.uid.subarray(0, 5));
    compactSoldiers(w);
    expect(Array.from(w.soldiers.uid.subarray(0, 5))).toEqual(before);
  });
});

describe('uid ring', () => {
  it('reuses a freed uid only after every other free uid has been handed out', () => {
    const w = createWorld(1);
    createSquad(w, spec(100)); // uids 0..99
    tag(w);
    const victim = w.soldiers.uid[10] as number;
    killSoldier(w, 10);
    compactSoldiers(w);
    expect(victim).toBe(10);
    // Spawn everything that is left, in squads of up to 255. The victim must come last.
    const seen: number[] = [];
    let left = w.freeUids.size;
    while (left > 1) {
      const n = Math.min(MAX_SQUAD_SOLDIERS, left - 1);
      const before = w.soldierCount;
      expect(createSquad(w, spec(n))).toBeGreaterThanOrEqual(0);
      for (let i = before; i < w.soldierCount; i++) seen.push(w.soldiers.uid[i] as number);
      left -= n;
      if (w.squadOrderLen === MAX_SQUADS) break;
    }
    expect(seen.includes(victim)).toBe(false);
    expectOk(w);
  });

  it('destroying a squad returns its uids to the tail', () => {
    const w = createWorld(1);
    const a = createSquad(w, spec(3)); // uids 0, 1, 2
    createSquad(w, spec(2)); // uids 3, 4
    expect(destroySquad(w, a)).toBe(true);
    expect(w.freeUids.size).toBe(MAX_SOLDIERS - 2);
    const next = createSquad(w, spec(1));
    expect(w.soldiers.uid[w.squads.first[next] as number]).toBe(5); // not 0: freed uids wait
    expectOk(w);
  });
});

describe('destroySquad and addSoldiers', () => {
  it('shifts later squads down and keeps their soldiers intact', () => {
    const w = createWorld(1);
    const a = createSquad(w, spec(3));
    const b = createSquad(w, spec(4));
    const c = createSquad(w, spec(2));
    tag(w);
    expect(destroySquad(w, b)).toBe(true);
    expect(destroySquad(w, b)).toBe(false);
    expect(w.soldierCount).toBe(5);
    expect(w.squads.first[c]).toBe(3);
    for (let i = 0; i < 5; i++)
      expect(w.soldiers.posX[i]).toBe((w.soldiers.uid[i] as number) * 7 + 1);
    expect(w.squads.alive[a]).toBe(1);
    expectOk(w);
    // The freed squad id is reused last, not first.
    expect(createSquad(w, spec(1))).toBe(3);
  });

  it('adds soldiers in the middle, shifting later squads up', () => {
    const w = createWorld(1);
    const a = createSquad(w, spec(3));
    const b = createSquad(w, spec(2));
    tag(w);
    expect(addSoldiers(w, a, 4, 80, 10, 20)).toBe(4);
    expect(w.squads.count[a]).toBe(7);
    expect(w.squads.first[b]).toBe(7);
    expect(w.soldierCount).toBe(9);
    expect(w.soldiers.hp[3]).toBe(80);
    expect(w.soldiers.slot[3]).toBe(3);
    for (let i = 0; i < 3; i++)
      expect(w.soldiers.posX[i]).toBe((w.soldiers.uid[i] as number) * 7 + 1);
    for (let i = 7; i < 9; i++)
      expect(w.soldiers.posX[i]).toBe((w.soldiers.uid[i] as number) * 7 + 1);
    expectOk(w);
  });

  it('caps a squad at 255 and ignores dead squads', () => {
    const w = createWorld(1);
    const a = createSquad(w, spec(250));
    expect(addSoldiers(w, a, 20, 100, 0, 0)).toBe(5);
    expect(addSoldiers(w, a, 1, 100, 0, 0)).toBe(0);
    destroySquad(w, a);
    expect(addSoldiers(w, a, 1, 100, 0, 0)).toBe(0);
    expectOk(w);
  });
});

describe('structures and shells', () => {
  it('keeps formation slots unique and dense after a death and a reinforcement', () => {
    const w = createWorld(1);
    const id = createSquad(w, spec(5));
    killSoldier(w, (w.squads.first[id] as number) + 1);
    compactSoldiers(w);
    addSoldiers(w, id, 1, 100, 0, 0);
    const first = w.squads.first[id] as number;
    const slots = Array.from(w.soldiers.slot.subarray(first, first + 5));
    expect(slots).toEqual([0, 1, 2, 3, 4]);
    expect(checkWorld(w)).toBeNull();
  });

  it('hand out the lowest free slot and refuse when full', () => {
    const w = createWorld(1);
    expect(addStructure(w, 1, 0, 0, 0, 500)).toBe(0);
    expect(addStructure(w, 1, 0, 0, 0, 500)).toBe(1);
    removeStructure(w, 0);
    expect(addStructure(w, 2, 1, 5, 5, 400)).toBe(0);
    for (let i = 2; i < MAX_STRUCTURES; i++) addStructure(w, 1, 0, 0, 0, 1);
    expect(addStructure(w, 1, 0, 0, 0, 1)).toBe(-1);
    expect(addShell(w, 1, 0, 0, 0, 10, 10, 5)).toBe(0);
    removeShell(w, 0);
    for (let i = 0; i < MAX_SHELLS; i++) addShell(w, 1, 0, 0, 0, 10, 10, 5);
    expect(addShell(w, 1, 0, 0, 0, 10, 10, 5)).toBe(-1);
  });
});

/** Every live soldier still carries the tag its uid was given at spawn. */
function tagsHold(w: World): boolean {
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    const first = w.squads.first[id] as number;
    for (let i = first; i < first + (w.squads.count[id] as number); i++) {
      if (w.soldiers.posX[i] !== (w.soldiers.uid[i] as number) * 7 + 1) return false;
    }
  }
  return true;
}

describe('property: random create, grow, kill, compact and destroy', () => {
  it.each([1, 2, 3, 4, 5])('keeps every invariant and every live uid (seed %d)', (seed) => {
    const w = createWorld(seed);
    const r = createRng(seed * 7919);
    const live = new Set<number>(); // squad ids we expect to be alive
    let kills = 0;
    let moves = 0;
    for (let step = 0; step < 3000; step++) {
      const op = rngBelow(r, 10);
      if (op < 3) {
        const id = createSquad(w, spec(1 + rngBelow(r, 40), { owner: rngBelow(r, 4) }));
        if (id >= 0) live.add(id);
        tag(w);
      } else if (op < 8 && w.soldierCount > 0) {
        for (let k = rngBelow(r, 6); k >= 0; k--) {
          if (killSoldier(w, rngBelow(r, w.soldierCount))) kills++;
        }
        if (rngBelow(r, 3) > 0) compactSoldiers(w);
      } else if (op === 8 && live.size > 0) {
        const ids = Array.from(live).sort((a, b) => a - b);
        const id = ids[rngBelow(r, ids.length)] as number;
        if (rngBelow(r, 2) === 0) {
          destroySquad(w, id);
          live.delete(id);
          moves++;
        } else {
          addSoldiers(w, id, 1 + rngBelow(r, 10), 50, 0, 0);
          tag(w);
        }
      }
      const bad = checkWorld(w);
      if (bad) throw new Error(`step ${step}: ${bad}`);
      // A soldier that was moved by a swap, compaction, shift or insert kept its record.
      if (!tagsHold(w)) throw new Error(`step ${step}: a live soldier lost its record`);
    }
    expect(kills).toBeGreaterThan(100);
    expect(moves).toBeGreaterThan(10);
    expect(w.squadOrderLen).toBe(live.size);
  });
});

describe('fx queue', () => {
  it('keeps the newest events when it overflows, oldest dropped first', () => {
    const w = createWorld(1);
    const total = MAX_FX_EVENTS + 40;
    for (let i = 0; i < total; i++) pushFx(w, 1, 0, 0, i, i, 0);
    expect(w.fx.count).toBeLessThanOrEqual(MAX_FX_EVENTS);
    expect(w.fx.count).toBeGreaterThan(MAX_FX_EVENTS / 2);
    // The last event pushed is the last one queued, and the queue stays in order.
    expect(w.fx.arg[w.fx.count - 1]).toBe(total - 1);
    for (let i = 1; i < w.fx.count; i++) {
      expect(w.fx.arg[i]).toBe((w.fx.arg[i - 1] as number) + 1);
    }
  });
});
