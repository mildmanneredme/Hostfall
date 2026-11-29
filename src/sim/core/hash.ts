import { FLAG_FRESH } from '../snapshot';
import { ORDER_RING, type IdRing, type World } from './world';

/**
 * 32-bit state hash of the whole world (docs/03 section 4.1). The worker reports it every
 * 50 ticks and determinism tests compare it. It covers everything that is game state: tick,
 * RNG, the live soldier range, live squads (with their queued orders), the squad order,
 * both id rings, and the live structures, shells and wellsprings. Stale bytes outside the
 * live ranges are not state and are not hashed. No allocation.
 */

export function mix(h: number, v: number): number {
  const x = Math.imul(h ^ (v | 0), 0x9e3779b1);
  return x ^ (x >>> 15);
}

type Numbers = ArrayLike<number>;

function hashRange(h: number, a: Numbers, from: number, to: number): number {
  let x = h;
  for (let i = from; i < to; i++) x = mix(x, a[i] as number);
  return x;
}

function hashRing(h: number, ring: IdRing): number {
  let x = mix(h, ring.size);
  for (let k = 0; k < ring.size; k++) {
    x = mix(x, ring.ids[(ring.head + k) % ring.ids.length] as number);
  }
  return x;
}

export function hashWorld(w: World): number {
  let h = 0x811c9dc5;
  h = mix(h, w.tick);
  h = hashRange(h, w.rng, 0, w.rng.length);
  h = mix(h, w.soldierCount);
  h = mix(h, w.pendingDead);

  const s = w.soldiers;
  const n = w.soldierCount;
  h = hashRange(h, s.uid, 0, n);
  h = hashRange(h, s.posX, 0, n);
  h = hashRange(h, s.posZ, 0, n);
  h = hashRange(h, s.velX, 0, n);
  h = hashRange(h, s.velZ, 0, n);
  h = hashRange(h, s.heading, 0, n);
  h = hashRange(h, s.hp, 0, n);
  h = hashRange(h, s.squad, 0, n);
  h = hashRange(h, s.slot, 0, n);
  h = hashRange(h, s.animState, 0, n);
  h = hashRange(h, s.animSeed, 0, n);
  // The "fresh" bit is presentation: the worker clears it when a snapshot is written, so whether a
  // snapshot was delivered in time must not change the state hash (replays compare it).
  for (let i = 0; i < n; i++) h = mix(h, (s.flags[i] as number) & ~FLAG_FRESH);

  h = mix(h, w.squadOrderLen);
  h = hashRange(h, w.squadOrder, 0, w.squadOrderLen);
  const q = w.squads;
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    h = mix(h, id);
    h = mix(h, q.centreX[id] as number);
    h = mix(h, q.centreZ[id] as number);
    h = mix(h, q.facing[id] as number);
    h = mix(h, q.unitType[id] as number);
    h = mix(h, q.owner[id] as number);
    h = mix(h, q.formation[id] as number);
    h = mix(h, q.stance[id] as number);
    h = mix(h, q.frontage[id] as number);
    h = mix(h, q.vet[id] as number);
    h = mix(h, q.first[id] as number);
    h = mix(h, q.count[id] as number);
    h = mix(h, q.dead[id] as number);
    h = mix(h, q.target[id] as number);
    h = mix(h, q.stateMeter[id] as number);
    h = mix(h, q.pathHandle[id] as number);
    const head = q.orderHead[id] as number;
    const len = q.orderLen[id] as number;
    h = mix(h, head);
    h = mix(h, len);
    for (let j = 0; j < len; j++) {
      const o = id * ORDER_RING + ((head + j) % ORDER_RING);
      h = mix(h, q.orderKind[o] as number);
      h = mix(h, q.orderX[o] as number);
      h = mix(h, q.orderZ[o] as number);
      h = mix(h, q.orderArg[o] as number);
    }
  }

  // Id rings: the order of the free ids is state (it decides which id is handed out next).
  h = hashRing(h, w.freeUids);
  h = hashRing(h, w.freeSquads);

  const st = w.structures;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0) continue;
    h = mix(h, i);
    h = mix(h, st.kind[i] as number);
    h = mix(h, st.owner[i] as number);
    h = mix(h, st.posX[i] as number);
    h = mix(h, st.posZ[i] as number);
    h = mix(h, st.hp[i] as number);
    h = mix(h, st.progress[i] as number);
  }
  const sh = w.shells;
  for (let i = 0; i < sh.alive.length; i++) {
    if (sh.alive[i] === 0) continue;
    h = mix(h, i);
    h = mix(h, sh.kind[i] as number);
    h = mix(h, sh.owner[i] as number);
    h = mix(h, sh.posX[i] as number);
    h = mix(h, sh.posZ[i] as number);
    h = mix(h, sh.targetX[i] as number);
    h = mix(h, sh.targetZ[i] as number);
    h = mix(h, sh.ticksLeft[i] as number);
  }
  const wp = w.wellsprings;
  h = mix(h, wp.count);
  for (let i = 0; i < wp.count; i++) {
    h = mix(h, wp.posX[i] as number);
    h = mix(h, wp.posZ[i] as number);
    h = mix(h, wp.owner[i] as number);
    h = mix(h, wp.remaining[i] as number);
  }
  return h >>> 0;
}
