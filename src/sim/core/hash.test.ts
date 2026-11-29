import { describe, expect, it } from 'vitest';
import { hashWorld } from './hash';
import { rngNext } from './rng';
import {
  addShell,
  clearFreshFlags,
  addStructure,
  compactSoldiers,
  createSquad,
  createWorld,
  killSoldier,
  ORDER_RING,
  type World,
} from './world';

function build(seed = 1): World {
  const w = createWorld(seed);
  createSquad(w, {
    owner: 0,
    unitType: 1,
    count: 6,
    hp: 100,
    x: 256,
    z: 512,
    facing: 100,
    formation: 1,
    stance: 2,
  });
  createSquad(w, {
    owner: 1,
    unitType: 2,
    count: 4,
    hp: 90,
    x: 1024,
    z: 2048,
    facing: 200,
    formation: 0,
    stance: 1,
  });
  addStructure(w, 3, 0, 100, 200, 500);
  addShell(w, 1, 1, 5, 6, 7, 8, 9);
  w.wellsprings.count = 2;
  w.wellsprings.posX[0] = 10;
  w.wellsprings.posZ[0] = 20;
  w.wellsprings.remaining[0] = 1000;
  w.squads.orderLen[0] = 2;
  w.squads.orderKind[0] = 1;
  w.squads.orderX[0] = 5;
  w.squads.orderKind[1] = 2;
  w.squads.orderZ[1] = 9;
  return w;
}

describe('hashWorld', () => {
  it('is the same for two worlds built the same way and across repeated calls', () => {
    const a = hashWorld(build());
    expect(hashWorld(build())).toBe(a);
    const w = build();
    expect(hashWorld(w)).toBe(hashWorld(w));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(2 ** 32);
  });

  it('does not depend on whether a snapshot has cleared the fresh flags', () => {
    // The worker clears them when it writes a snapshot, which depends on delivery, not on the sim.
    const w = build();
    expect(w.soldiers.flags[0]).not.toBe(0); // newly created soldiers are fresh
    const before = hashWorld(w);
    clearFreshFlags(w);
    expect(w.soldiers.flags[0]).toBe(0);
    expect(hashWorld(w)).toBe(before);
  });

  it('differs for a different seed (the RNG state is hashed)', () => {
    expect(hashWorld(build(2))).not.toBe(hashWorld(build(1)));
  });

  it('changes when the RNG advances or the tick changes', () => {
    const w = build();
    const h = hashWorld(w);
    rngNext(w.rng);
    const h2 = hashWorld(w);
    expect(h2).not.toBe(h);
    w.tick++;
    expect(hashWorld(w)).not.toBe(h2);
  });

  it('changes when any soldier field of any live soldier changes', () => {
    const fields = [
      'uid',
      'posX',
      'posZ',
      'velX',
      'velZ',
      'heading',
      'hp',
      'squad',
      'slot',
      'animState',
      'animSeed',
      'flags',
    ] as const;
    const base = hashWorld(build());
    for (const f of fields) {
      for (const i of [0, 5, 9]) {
        const w = build();
        const a = w.soldiers[f];
        a[i] = (a[i] as number) + 1;
        expect(hashWorld(w), `${f}[${i}]`).not.toBe(base);
      }
    }
  });

  it('changes when any squad field changes', () => {
    const fields = [
      'centreX',
      'centreZ',
      'facing',
      'unitType',
      'owner',
      'formation',
      'stance',
      'first',
      'count',
      'dead',
      'target',
      'stateMeter',
      'pathHandle',
      'orderHead',
      'orderLen',
    ] as const;
    const base = hashWorld(build());
    for (const f of fields) {
      for (const id of [0, 1]) {
        const w = build();
        const a = w.squads[f];
        a[id] = (a[id] as number) + 1;
        expect(hashWorld(w), `${f}[${id}]`).not.toBe(base);
      }
    }
  });

  it('changes when a queued order changes but not when unused order slots do', () => {
    const base = hashWorld(build());
    for (const f of ['orderKind', 'orderX', 'orderZ', 'orderArg'] as const) {
      for (const j of [0, 1]) {
        const w = build();
        const a = w.squads[f];
        a[j] = (a[j] as number) + 1;
        expect(hashWorld(w), `${f}[${j}]`).not.toBe(base);
      }
    }
    const w = build();
    w.squads.orderKind[ORDER_RING - 1] = 77; // beyond orderLen: not state
    expect(hashWorld(w)).toBe(base);
  });

  it('changes when a structure, shell or wellspring field changes', () => {
    const base = hashWorld(build());
    for (const f of ['kind', 'owner', 'posX', 'posZ', 'hp', 'progress'] as const) {
      const w = build();
      w.structures[f][0] = (w.structures[f][0] as number) + 1;
      expect(hashWorld(w), `structure ${f}`).not.toBe(base);
    }
    for (const f of ['kind', 'owner', 'posX', 'posZ', 'targetX', 'targetZ', 'ticksLeft'] as const) {
      const w = build();
      w.shells[f][0] = (w.shells[f][0] as number) + 1;
      expect(hashWorld(w), `shell ${f}`).not.toBe(base);
    }
    for (const f of ['posX', 'posZ', 'owner', 'remaining'] as const) {
      const w = build();
      w.wellsprings[f][0] = (w.wellsprings[f][0] as number) + 1;
      expect(hashWorld(w), `wellspring ${f}`).not.toBe(base);
    }
    const w = build();
    w.structures.alive[0] = 0;
    expect(hashWorld(w)).not.toBe(base);
  });

  it('changes with the order of the free-uid ring, which decides the next uid', () => {
    const a = build();
    const b = build();
    // Same live state, but the free ring was filled in a different order.
    const ring = b.freeUids;
    const x = ring.ids[ring.head] as number;
    ring.ids[ring.head] = ring.ids[ring.head + 1] as number;
    ring.ids[ring.head + 1] = x;
    expect(hashWorld(b)).not.toBe(hashWorld(a));
  });

  it('ignores stale bytes outside the live ranges', () => {
    const w = build();
    const h = hashWorld(w);
    w.soldiers.posX[w.soldierCount + 3] = 12345;
    w.soldiers.hp[MAX_STALE] = 9;
    expect(hashWorld(w)).toBe(h);
  });

  it('tracks kills: it changes on a kill and settles after compaction', () => {
    const w = build();
    const h = hashWorld(w);
    killSoldier(w, 2);
    const h1 = hashWorld(w);
    expect(h1).not.toBe(h);
    compactSoldiers(w);
    const h2 = hashWorld(w);
    expect(h2).not.toBe(h1);
    // The same history on a second world gives the same hashes.
    const v = build();
    killSoldier(v, 2);
    expect(hashWorld(v)).toBe(h1);
    compactSoldiers(v);
    expect(hashWorld(v)).toBe(h2);
  });
});

const MAX_STALE = 16000;
