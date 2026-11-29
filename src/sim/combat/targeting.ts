import { CommandType, Stance } from '../commands';
import { isqrt } from '../core/fixed';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { mix } from '../core/hash';
import { MAX_SQUADS, NONE, ORDER_RING, type World } from '../core/world';
import { HASH_SHIFT, type HeightGrid, type Movement } from '../nav';
import { damageSystem } from './damage';
import { registerAbilities } from './abilities';
import { registerMorale } from './morale';
import { registerShells } from './shells';
import type { UnitTable } from './units';

/**
 * Squad targeting (docs/01 section 5, step 1): staggered acquisition through the spatial hash,
 * stance behaviour, pursuit and leash.
 *
 * Each squad is looked at once every STAGGER ticks (`id % STAGGER == tick % STAGGER`), so the
 * cost per tick is a quarter of a full pass. A squad keeps its target while the target lives and
 * stays inside the leash; otherwise it looks for the nearest enemy soldier within its acquire
 * range (only within weapon range when holding) and targets that soldier's squad.
 *
 * Pursuit reuses the order queue: the system pushes one `Move` to the front of a squad's ring
 * (the squad's own, marked in `pursuitX/Z`), updates it as the target moves, and takes it off when
 * the target is gone or the squad is in range. Player orders are never touched: a squad pursues
 * only when its queue is empty or its front order is an attack-move, and any other order that
 * arrives pushes the pursuit order out of the front, so it is dropped on the next look.
 *
 * Not yet: weighting by counter value (needs the damage table of M5-T3) and shell targets (M5-T4).
 */

/** Ticks between looks at one squad. */
export const TARGET_STAGGER = 4;
/** A target farther than this many times the acquire range is dropped. */
export const LEASH_NUM = 3;
export const LEASH_DEN = 2;
/** An aggressive squad closes to this share of its weapon range (percent). */
export const STAND_OFF_PCT = 80;
/** A skirmisher backs away when the enemy is inside this share of its range, to this share. */
export const KITE_TRIGGER_PCT = 50;
export const KITE_TO_PCT = 75;
/** The pursuit order moves only when the target point shifted by more than this, Q8 (3 m). */
export const PURSUIT_SLACK = 768;
/**
 * Targeting measures from the squad centre, but a squad is a body of soldiers some metres across,
 * so a holding squad looks this far (Q8, 4 m) past its weapon range to count the soldiers on its
 * near edge.
 */
export const HOLD_PAD = 1024;

export interface Combat {
  readonly units: UnitTable;
  readonly mv: Movement;
  /** Per squad: 1 while the front order is this system's pursuit move, and its point. */
  readonly pursuing: Uint8Array;
  readonly pursuitX: Int32Array;
  readonly pursuitZ: Int32Array;
  /** Gameplay ground height, or null for flat ground (no high-ground effects). */
  readonly heights: HeightGrid | null;
  /** Damage dealt per squad, the source of veterancy ranks. */
  readonly xp: Int32Array;
  /** Artillery: ticks each squad has stood still, counting up to its deploy time. */
  readonly deployed: Uint16Array;
  /** Scratch for the damage system: distance of each target soldier to the attacker,
   * and the squads destroyed this tick. */
  readonly scratch: Int32Array;
  readonly doomed: Uint16Array;
  /** Per squad: 1 when it fires at half rate (out of ammunition); the supply system sets it. */
  readonly halfRate: Uint8Array;
  /** Morale lost per squad, 0 (full) to 1000 (routed); see morale.ts. */
  readonly moraleLost: Int16Array;
  readonly routed: Uint8Array;
  /** Tick of the last hit taken, and 1 when the squad stands in a battle line. */
  readonly lastHit: Uint32Array;
  readonly battle: Uint8Array;
  /** Per officer squad: the squad it is attached to, or NONE. Per squad: 1 when an officer is with it. */
  readonly host: Uint16Array;
  readonly escorted: Uint8Array;
  /** Per squad: 1 when the supply system knows the squad is outside its supply net. */
  readonly unsupplied: Uint8Array;
  /** Shell impacts this tick: per squad, 1 when hit and where (Q8), for the morale pass in reap. */
  readonly shellHit: Uint8Array;
  readonly shellX: Int32Array;
  readonly shellZ: Int32Array;
  /** Brace and Deploy toggles: 1 while a squad is braced, and 1 while an artillery squad is packed. */
  readonly braced: Uint8Array;
  readonly packed: Uint8Array;
  /** Volley: tick from which it can be used again, and 1 while one is loaded (until `volleyUntil`). */
  readonly volleyReady: Uint32Array;
  readonly volleyLoaded: Uint8Array;
  readonly volleyUntil: Uint32Array;
  /** Squads that pursued or kited this tick, for tests. */
  looked: number;
}

export function createCombat(
  units: UnitTable,
  mv: Movement,
  heights: HeightGrid | null = null,
): Combat {
  return {
    units,
    mv,
    pursuing: new Uint8Array(MAX_SQUADS),
    pursuitX: new Int32Array(MAX_SQUADS),
    pursuitZ: new Int32Array(MAX_SQUADS),
    heights,
    xp: new Int32Array(MAX_SQUADS),
    halfRate: new Uint8Array(MAX_SQUADS),
    moraleLost: new Int16Array(MAX_SQUADS),
    routed: new Uint8Array(MAX_SQUADS),
    lastHit: new Uint32Array(MAX_SQUADS),
    battle: new Uint8Array(MAX_SQUADS),
    host: new Uint16Array(MAX_SQUADS).fill(NONE),
    escorted: new Uint8Array(MAX_SQUADS),
    unsupplied: new Uint8Array(MAX_SQUADS),
    shellHit: new Uint8Array(MAX_SQUADS),
    shellX: new Int32Array(MAX_SQUADS),
    shellZ: new Int32Array(MAX_SQUADS),
    deployed: new Uint16Array(MAX_SQUADS),
    braced: new Uint8Array(MAX_SQUADS),
    packed: new Uint8Array(MAX_SQUADS),
    volleyReady: new Uint32Array(MAX_SQUADS),
    volleyLoaded: new Uint8Array(MAX_SQUADS),
    volleyUntil: new Uint32Array(MAX_SQUADS),
    scratch: new Int32Array(256),
    doomed: new Uint16Array(MAX_SQUADS),
    looked: 0,
  };
}

/** Registers the targeting system in the Targeting phase. */
export function registerCombat(sim: Sim, c: Combat): void {
  sim.hashers.push((w, h) => {
    // Combat state that is not in the World: damage dealt, the combat halt, and pursuit and deploy.
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      h = mix(h, c.xp[id] as number);
      h = mix(h, c.mv.haltUntil[id] as number);
      h = mix(h, c.pursuing[id] as number);
      h = mix(h, c.deployed[id] as number);
      h = mix(h, c.mv.haltKind[id] as number);
      h = mix(h, c.mv.haltX[id] as number);
      h = mix(h, c.mv.haltZ[id] as number);
      h = mix(mix(h, c.moraleLost[id] as number), c.routed[id] as number);
      h = mix(mix(h, c.lastHit[id] as number), c.battle[id] as number);
      h = mix(mix(h, c.host[id] as number), c.escorted[id] as number);
      h = mix(mix(h, c.braced[id] as number), c.packed[id] as number);
      h = mix(mix(h, c.volleyReady[id] as number), c.volleyLoaded[id] as number);
    }
    return h;
  });
  registerSystem(sim, 'targeting', Phase.Targeting, (w) => targetingSystem(w, c));
  registerShells(sim, c);
  registerMorale(sim, c);
  registerAbilities(sim, c);
  registerSystem(sim, 'damage', Phase.Damage, (w) => damageSystem(w, c));
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return isqrt(dx * dx + dz * dz);
}

function frontAt(w: World, id: number): number {
  const q = w.squads;
  return id * ORDER_RING + (q.orderHead[id] as number);
}

/** True when the squad's front order is the pursuit move this system placed. */
function frontIsPursuit(w: World, c: Combat, id: number): boolean {
  if (c.pursuing[id] === 0) return false;
  const q = w.squads;
  if ((q.orderLen[id] as number) === 0) return false;
  const at = frontAt(w, id);
  return (
    q.orderKind[at] === CommandType.Move &&
    q.orderX[at] === c.pursuitX[id] &&
    q.orderZ[at] === c.pursuitZ[id]
  );
}

function dropPursuit(w: World, c: Combat, id: number): void {
  if (frontIsPursuit(w, c, id)) {
    const q = w.squads;
    q.orderHead[id] = ((q.orderHead[id] as number) + 1) % ORDER_RING;
    q.orderLen[id] = (q.orderLen[id] as number) - 1;
  }
  c.pursuing[id] = 0;
}

/** Puts or updates the pursuit move to (x, z). Returns false when the ring is full. */
function setPursuit(w: World, c: Combat, id: number, px: number, pz: number): boolean {
  const q = w.squads;
  const x = Math.max(0, Math.min(c.mv.mapQ8, px));
  const z = Math.max(0, Math.min(c.mv.mapQ8, pz));
  if (frontIsPursuit(w, c, id)) {
    if (dist(x, z, c.pursuitX[id] as number, c.pursuitZ[id] as number) <= PURSUIT_SLACK)
      return true;
    const at = frontAt(w, id);
    q.orderX[at] = x;
    q.orderZ[at] = z;
  } else {
    c.pursuing[id] = 0;
    const len = q.orderLen[id] as number;
    if (len >= ORDER_RING) return false;
    const head = ((q.orderHead[id] as number) + ORDER_RING - 1) % ORDER_RING;
    const at = id * ORDER_RING + head;
    q.orderHead[id] = head;
    q.orderLen[id] = len + 1;
    q.orderKind[at] = CommandType.Move;
    q.orderX[at] = x;
    q.orderZ[at] = z;
    q.orderArg[at] = NONE;
  }
  c.pursuing[id] = 1;
  c.pursuitX[id] = x;
  c.pursuitZ[id] = z;
  return true;
}

/**
 * Nearest enemy squad to (x, z) within `radius`, by soldier distance; NONE if there is none.
 * Scans the hash cells directly and keeps a running nearest, so a crowd of friendly soldiers
 * cannot crowd an enemy out of a result buffer. Ties go to the lower squad id.
 */
function nearestEnemy(w: World, c: Combat, owner: number, x: number, z: number, radius: number) {
  const s = w.soldiers;
  const h = c.mv.hash;
  const c0 = Math.max(0, Math.min(h.cols - 1, (x - radius) >> HASH_SHIFT));
  const c1 = Math.max(0, Math.min(h.cols - 1, (x + radius) >> HASH_SHIFT));
  const r0 = Math.max(0, Math.min(h.rows - 1, (z - radius) >> HASH_SHIFT));
  const r1 = Math.max(0, Math.min(h.rows - 1, (z + radius) >> HASH_SHIFT));
  const r2 = radius * radius;
  let best = NONE;
  let bestD = r2 + 1;
  for (let r = r0; r <= r1; r++) {
    for (let col = c0; col <= c1; col++) {
      const cell = r * h.cols + col;
      const end = h.cellStart[cell + 1] as number;
      for (let k = h.cellStart[cell] as number; k < end; k++) {
        const i = h.items[k] as number;
        const sq = s.squad[i] as number;
        if (sq === NONE || w.squads.alive[sq] === 0 || w.squads.owner[sq] === owner) continue;
        const dx = (s.posX[i] as number) - x;
        const dz = (s.posZ[i] as number) - z;
        const d = dx * dx + dz * dz;
        if (d < bestD || (d === bestD && sq < best)) {
          bestD = d;
          best = sq;
        }
      }
    }
  }
  return best;
}

function targetingSystem(w: World, c: Combat): void {
  const q = w.squads;
  const phase = w.tick % TARGET_STAGGER;
  c.looked = 0;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    if (id % TARGET_STAGGER !== phase) continue;
    if (q.alive[id] === 0 || (q.count[id] as number) === 0) continue;
    c.looked++;
    const ut = q.unitType[id] as number;
    if (c.units.unarmed[ut] === 1 || c.routed[id] === 1) {
      // Wagons, banner bearers and routed squads never look for a fight; they can still be hit.
      q.target[id] = NONE;
      dropPursuit(w, c, id);
      continue;
    }
    const stance = q.stance[id] as number;
    const x = q.centreX[id] as number;
    const z = q.centreZ[id] as number;
    if (stance === Stance.Passive) {
      q.target[id] = NONE;
      dropPursuit(w, c, id);
      continue;
    }
    const acquire = c.units.acquire[ut] as number;
    const range = c.units.range[ut] as number;
    const owner = q.owner[id] as number;
    const front = (q.orderLen[id] as number) > 0 ? (q.orderKind[frontAt(w, id)] as number) : -1;
    const holding = stance === Stance.Hold || front === CommandType.Hold;

    // Keep the target while it lives and stays inside the leash.
    let t = q.target[id] as number;
    if (t !== NONE) {
      const ok =
        t < MAX_SQUADS &&
        q.alive[t] === 1 &&
        (q.count[t] as number) > 0 &&
        dist(x, z, q.centreX[t] as number, q.centreZ[t] as number) <=
          (acquire * LEASH_NUM) / LEASH_DEN;
      if (!ok) t = NONE;
    }
    if (t === NONE) t = nearestEnemy(w, c, owner, x, z, holding ? range + HOLD_PAD : acquire);
    q.target[id] = t;

    // Pursuit only for a squad with no player order, or one on attack-move.
    const free = (q.orderLen[id] as number) === 0 || front === CommandType.AttackMove;
    let mine = frontIsPursuit(w, c, id);
    if (mine && (q.orderLen[id] as number) > 1) {
      // A player order queued behind the pursuit must not wait on it: only an attack-move
      // behind it (the squad's own march) lets the pursuit stay.
      const next = id * ORDER_RING + (((q.orderHead[id] as number) + 1) % ORDER_RING);
      if (q.orderKind[next] !== CommandType.AttackMove) {
        dropPursuit(w, c, id);
        mine = false;
      }
    }
    if (t === NONE || holding || !(free || mine)) {
      if (c.pursuing[id] === 1) dropPursuit(w, c, id);
      continue;
    }
    const tx = q.centreX[t] as number;
    const tz = q.centreZ[t] as number;
    const d = dist(x, z, tx, tz);
    if (stance === Stance.Skirmish && d < (range * KITE_TRIGGER_PCT) / 100) {
      // Too close: back away along the line from the enemy to a comfortable distance.
      const want = (range * KITE_TO_PCT) / 100;
      setPursuit(
        w,
        c,
        id,
        tx + Math.trunc(((x - tx) * want) / Math.max(1, d)),
        tz + Math.trunc(((z - tz) * want) / Math.max(1, d)),
      );
    } else if (d > range) {
      // Close to the stand-off distance from the target, along the line to it.
      const stand = (range * STAND_OFF_PCT) / 100;
      setPursuit(
        w,
        c,
        id,
        tx + Math.trunc(((x - tx) * stand) / Math.max(1, d)),
        tz + Math.trunc(((z - tz) * stand) / Math.max(1, d)),
      );
    } else if (c.pursuing[id] === 1) {
      dropPursuit(w, c, id);
    }
  }
}
