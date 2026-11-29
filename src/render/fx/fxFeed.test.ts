import { describe, expect, it } from 'vitest';
import { FxKind } from '../../sim/snapshot';
import type { Fx } from './fx';
import { createSquadMotion } from './fx';
import { createFxFeed, type FxEventSource } from './fxFeed';

interface Ev {
  kind: number;
  owner: number;
  squad?: number;
  arg?: number;
  x: number;
  z: number;
  x2?: number;
  z2?: number;
}

function source(list: readonly Ev[]): FxEventSource {
  return {
    fxCount: list.length,
    fxKind: (i) => list[i]!.kind,
    fxOwner: (i) => list[i]!.owner,
    fxSquad: (i) => list[i]!.squad ?? 0,
    fxArg: (i) => list[i]!.arg ?? 0,
    fxX: (i) => list[i]!.x,
    fxZ: (i) => list[i]!.z,
    fxX2: (i) => list[i]!.x2 ?? 0,
    fxZ2: (i) => list[i]!.z2 ?? 0,
  };
}

function recorder() {
  const hits: number[][] = [];
  const deaths: number[][] = [];
  const fx = {
    hit: (...a: number[]) => hits.push(a),
    death: (...a: number[]) => deaths.push(a),
  } as unknown as Fx;
  return { fx, hits, deaths };
}

function table() {
  const t = createSquadMotion(8);
  // Owner 0: Compact (0) at x 0; owner 1: Kilnborn (2) at x 50.
  t.x[0] = 0;
  t.owner[0] = 0;
  t.faction[0] = 0;
  t.x[1] = 50;
  t.owner[1] = 1;
  t.faction[1] = 2;
  t.count = 2;
  return t;
}

describe('createFxFeed', () => {
  it('sprays a hit back along the volley that preceded it, in the defender faction', () => {
    const r = recorder();
    const feed = createFxFeed(r.fx, table());
    feed.apply(
      source([
        { kind: FxKind.Shot, owner: 0, squad: 3, x: 0, z: 0, x2: 40, z2: 0 },
        { kind: FxKind.Hit, owner: 0, squad: 3, x: 45, z: 2 },
      ]),
      7,
    );
    expect(r.hits).toEqual([[45, 2, 40, 0, 2, 7]]);
  });

  it('does not reuse a volley direction from an earlier snapshot', () => {
    const r = recorder();
    const feed = createFxFeed(r.fx, table());
    feed.apply(source([{ kind: FxKind.Shot, owner: 0, squad: 3, x: 0, z: 0, x2: 40, z2: 0 }]), 1);
    feed.apply(source([{ kind: FxKind.Hit, owner: 0, squad: 3, x: 45, z: 2 }]), 2);
    expect(r.hits[0]!.slice(2, 4)).toEqual([0, 0]);
  });

  it('bursts a death in its victim owner faction', () => {
    const r = recorder();
    createFxFeed(r.fx, table()).apply(source([{ kind: FxKind.Death, owner: 1, x: 10, z: 20 }]), 3);
    expect(r.deaths).toEqual([[10, 20, 2, 3]]);
  });

  it('turns a shell impact into a ring of sprays plus a burst', () => {
    const r = recorder();
    createFxFeed(r.fx, table()).apply(
      source([{ kind: FxKind.ShellImpact, owner: 0, arg: 60, x: 48, z: 0 }]),
      1,
    );
    expect(r.hits.length).toBe(7);
    expect(r.deaths.length).toBe(1);
    // Sprays stay within the 6 m blast radius.
    for (const h of r.hits) expect(Math.hypot(h[0]! - 48, h[1]!)).toBeLessThanOrEqual(6.001);
  });

  it('ignores snapshots with no events', () => {
    const r = recorder();
    createFxFeed(r.fx, table()).apply(source([]), 1);
    expect(r.hits.length + r.deaths.length).toBe(0);
  });
});
