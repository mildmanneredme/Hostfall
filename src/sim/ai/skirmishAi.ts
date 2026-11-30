import { CommandType, MAX_PLAYERS } from '../commands';
import { mix } from '../core/hash';
import { giveOrder } from '../core/commandQueue';
import { isqrt } from '../core/fixed';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { MAX_SQUADS, NONE, type World } from '../core/world';

/**
 * Skirmish AI (M8, first cut). It commands every squad of one player through the same orders a
 * human gives, thinking in time slices: each squad is looked at once per `thinkTicks`, offset by
 * its id, so the cost per tick is a small share of a full pass.
 *
 * It plays the fight, not an economy (the economy arrives with M7): a squad with no orders
 * attack-moves at the nearest enemy squad; a squad worn down below `retreatPct` of its full size
 * falls back to the player's rally point and stays out of the fight; and nothing waits for an
 * attack signal after `openingTicks`, so the army moves out together. Difficulty changes only how
 * fast and how well it thinks. There are no hidden bonuses on any level.
 */

export type Difficulty = 'easy' | 'normal' | 'hard';

interface Level {
  /** Ticks between looks at one squad. */
  think: number;
  /** Ticks the army waits at its start before the first order. */
  opening: number;
  /** Squads below this percent of their full size retreat; 0 never retreats. */
  retreatPct: number;
  /** Aim at the nearest enemy squad (true) or at the middle of the enemy army (false). */
  nearest: boolean;
  /** Idle squads that must be gathered before the army first moves out (it then keeps attacking). */
  wave: number;
  /**
   * After the first wave, fresh squads wait at the rally point until this many are there, then
   * go together; 0 sends each one alone as soon as it is built (beaten in detail).
   */
  reinforce: number;
}

/** A squad within this many metres of the rally point counts as waiting there. */
const WAIT_RADIUS = 40;
/** A retreated squad rejoins once it is back at this percent of its full size. */
const RECOVER_PCT = 70;
/** The longest a waiting squad is held for company: 60 s of game time. */
const HOLD_MAX_TICKS = 600;

export const LEVELS: Record<Difficulty, Level> = {
  easy: { think: 60, opening: 400, retreatPct: 0, nearest: false, wave: 8, reinforce: 0 },
  normal: { think: 20, opening: 150, retreatPct: 20, nearest: true, wave: 6, reinforce: 3 },
  hard: { think: 10, opening: 50, retreatPct: 35, nearest: true, wave: 4, reinforce: 4 },
};

export interface SkirmishAi {
  readonly player: number;
  readonly level: Level;
  /** Full squad size by unit type, for strength percentages. */
  readonly fullSize: ArrayLike<number>;
  /** Per squad: 1 once it has been sent to the rally point. */
  readonly retreating: Uint8Array;
  /** Where retreating squads go, Q8. */
  readonly rallyX: number;
  readonly rallyZ: number;
  /** Centre of the enemy army, refreshed at the start of each think pass. */
  enemyX: number;
  enemyZ: number;
  enemies: number;
  /** 1 once the first wave has moved out; from then on idle squads attack at once. */
  launched: number;
  /** 1 while a group of waiting squads is being released to attack (set each think pass). */
  releasing: number;
  /** Tick the oldest waiting squad arrived at the rally point, or -1 when none waits. */
  waitSince: number;
  /** 1 while no enemy squad is left and the army marches on structures. */
  structuresOnly: number;
  /** Gather `level.wave` idle squads before the first move (for a match with an economy). */
  readonly gather: boolean;
  /** Per unit type: 1 when the AI fights with it. Absent means every type fights. */
  readonly army: ArrayLike<number> | null;
  readonly startTick: number;
}

/** Whether this AI orders the squad to fight (builders and logistics units are left alone). */
function fights(ai: SkirmishAi, type: number): boolean {
  return ai.army === null || ai.army[type] === 1;
}

export function createSkirmishAi(
  player: number,
  difficulty: Difficulty,
  fullSize: ArrayLike<number>,
  rallyX: number,
  rallyZ: number,
  startTick = 0,
  gather = false,
  army: ArrayLike<number> | null = null,
): SkirmishAi {
  return {
    player,
    level: LEVELS[difficulty],
    fullSize,
    retreating: new Uint8Array(MAX_SQUADS),
    rallyX,
    rallyZ,
    enemyX: 0,
    enemyZ: 0,
    enemies: 0,
    launched: 0,
    releasing: 0,
    waitSince: -1,
    structuresOnly: 0,
    gather,
    army,
    startTick,
  };
}

/** Registers the AI in the Ai phase and joins its state to the sim hash. */
export function registerSkirmishAi(sim: Sim, ai: SkirmishAi): void {
  registerSystem(sim, `ai-${ai.player}`, Phase.Ai, (w) => aiSystem(w, ai));
  sim.hashers.push((w, h) => {
    for (let k = 0; k < w.squadOrderLen; k++) {
      h = mix(h, ai.retreating[w.squadOrder[k] as number] as number);
    }
    return mix(
      mix(mix(mix(mix(mix(h, ai.enemyX), ai.enemyZ), ai.launched), ai.releasing), ai.waitSince),
      ai.waitSince,
    );
  });
}

function aiSystem(w: World, ai: SkirmishAi): void {
  const q = w.squads;
  // A destroyed squad's id is reused by the next one built: it must not inherit a retreat. Every
  // tick, because a squad can die and its id be taken again within one think interval.
  for (let id = 0; id < MAX_SQUADS; id++) {
    if (q.alive[id] === 0) ai.retreating[id] = 0;
  }
  if (w.tick - ai.startTick < ai.level.opening) return;
  const think = ai.level.think;

  // The enemy's centre, once per pass of the whole army.
  if (w.tick % think === 0) {
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (q.owner[id] === ai.player) continue;
      sx += q.centreX[id] as number;
      sz += q.centreZ[id] as number;
      n++;
    }
    ai.structuresOnly = 0;
    if (n === 0) {
      ai.structuresOnly = 1;
      // No enemy squad left: the army marches on the enemy's structures instead.
      const st = w.structures;
      for (let i = 0; i < st.alive.length; i++) {
        if (
          st.alive[i] === 0 ||
          st.owner[i] === ai.player ||
          (st.owner[i] as number) >= MAX_PLAYERS
        ) {
          continue;
        }
        sx += st.posX[i] as number;
        sz += st.posZ[i] as number;
        n++;
      }
    }
    ai.enemies = n;
    if (n > 0) {
      ai.enemyX = Math.trunc(sx / n);
      ai.enemyZ = Math.trunc(sz / n);
    }
  }
  if (ai.enemies === 0) return;
  if (w.tick % think === 0) {
    ai.releasing = 0;
    if (ai.launched === 1 && ai.level.reinforce > 0) {
      const n = waitingCount(w, ai);
      if (n === 0) ai.waitSince = -1;
      else {
        if (ai.waitSince < 0) ai.waitSince = w.tick;
        // A group goes once it is big enough, or has waited so long that no more is coming.
        if (n >= ai.level.reinforce || w.tick - ai.waitSince >= HOLD_MAX_TICKS) {
          ai.releasing = 1;
          ai.waitSince = -1;
        }
      }
    }
  }
  if (ai.gather && ai.launched === 0) {
    // Gather first: a trickle of squads attacking one by one would be beaten in detail.
    let idle = 0;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      if (
        q.owner[id] === ai.player &&
        fights(ai, q.unitType[id] as number) &&
        (q.orderLen[id] as number) === 0
      ) {
        idle++;
      }
    }
    if (idle < ai.level.wave) return;
    ai.launched = 1;
  }

  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    if (q.owner[id] !== ai.player || (w.tick + id) % think !== 0) continue;
    if (!fights(ai, q.unitType[id] as number)) continue;
    const full = (ai.fullSize[q.unitType[id] as number] as number) || 1;
    const strength = Math.trunc(((q.count[id] as number) * 100) / full);

    if (ai.retreating[id] === 1) {
      // A squad that fell back and has been built up again at the rally point rejoins the army.
      if (strength < RECOVER_PCT || !waiting(q, id, ai)) continue;
      ai.retreating[id] = 0;
    }
    if (strength < ai.level.retreatPct) {
      ai.retreating[id] = 1;
      giveOrder(w, id, CommandType.Retreat, ai.rallyX, ai.rallyZ, NONE, false);
      continue;
    }
    // Squads already marching (or fighting on an attack-move) keep going unless idle.
    const idle = (q.orderLen[id] as number) === 0;
    if (!idle) continue;
    // Fresh squads at the rally point wait for enough company, then go together.
    if (ai.gather && ai.level.reinforce > 0 && ai.launched === 1 && waiting(q, id, ai)) {
      if (ai.releasing === 0) continue;
    }
    let tx = ai.enemyX;
    let tz = ai.enemyZ;
    if (ai.structuresOnly === 1) {
      const near = nearestStructure(w, ai.player, q.centreX[id] as number, q.centreZ[id] as number);
      if (near >= 0) {
        tx = w.structures.posX[near] as number;
        tz = w.structures.posZ[near] as number;
      }
    } else if (ai.level.nearest) {
      const near = nearestEnemySquad(
        w,
        ai.player,
        q.centreX[id] as number,
        q.centreZ[id] as number,
      );
      if (near !== NONE) {
        tx = q.centreX[near] as number;
        tz = q.centreZ[near] as number;
      }
    }
    giveOrder(w, id, CommandType.AttackMove, tx, tz, NONE, false);
  }
}

/** Whether an idle squad is standing at the rally point. */
function waiting(q: World['squads'], id: number, ai: SkirmishAi): boolean {
  const dx = (q.centreX[id] as number) - ai.rallyX;
  const dz = (q.centreZ[id] as number) - ai.rallyZ;
  const r = WAIT_RADIUS * 256;
  return dx * dx + dz * dz <= r * r;
}

/** Idle, healthy squads of this AI standing at the rally point. */
function waitingCount(w: World, ai: SkirmishAi): number {
  const q = w.squads;
  let n = 0;
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    if (q.owner[id] !== ai.player || !fights(ai, q.unitType[id] as number)) continue;
    if ((q.orderLen[id] as number) !== 0 || ai.retreating[id] === 1) continue;
    if (waiting(q, id, ai)) n++;
  }
  return n;
}

function nearestStructure(w: World, player: number, x: number, z: number): number {
  const st = w.structures;
  let best = -1;
  let bestD = 0x7fffffff;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0 || st.owner[i] === player || (st.owner[i] as number) >= MAX_PLAYERS) {
      continue;
    }
    const dx = (st.posX[i] as number) - x;
    const dz = (st.posZ[i] as number) - z;
    const d = isqrt(dx * dx + dz * dz);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function nearestEnemySquad(w: World, player: number, x: number, z: number): number {
  const q = w.squads;
  let best = NONE;
  let bestD = 0x7fffffff;
  for (let k = 0; k < w.squadOrderLen; k++) {
    const id = w.squadOrder[k] as number;
    if (q.owner[id] === player) continue;
    const dx = (q.centreX[id] as number) - x;
    const dz = (q.centreZ[id] as number) - z;
    const d = isqrt(dx * dx + dz * dz);
    if (d < bestD || (d === bestD && id < best)) {
      bestD = d;
      best = id;
    }
  }
  return best;
}
