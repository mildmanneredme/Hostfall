import { MAX_SQUADS, NONE, type World } from '../core/world';
import { isqrt } from '../core/fixed';
import { MAX_PLAYERS, Stance } from '../commands';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { damageStructure, type Economy } from './economy';

/**
 * Squads against structures (M8). A squad that is not fighting enemy soldiers and stands within
 * weapon reach of an enemy structure hits it, once per weapon cooldown, for the squad's soldiers
 * times their weapon damage. Structures are far tougher than soldiers, so the damage is scaled
 * by `SIEGE_PCT` (interim, docs/decisions.md). It uses the squad's own orders: nothing here moves
 * a squad, a human or the AI marches it to the structure first.
 */

/** Share of a weapon's damage that lands on a structure, percent (interim). */
export const SIEGE_PCT = 20;
/** Reach past the weapon's range, Q8 (4 m): the structure's footprint, since squads aim at its centre. */
export const SIEGE_PAD = 1024;
/** `WeaponKindId.artillery`, repeated here so the economy does not import combat. */
const ARTILLERY = 2;

export interface SiegeUnits {
  readonly unarmed: ArrayLike<number>;
  readonly range: ArrayLike<number>;
  readonly damage: ArrayLike<number>;
  readonly cooldown: ArrayLike<number>;
  /** WeaponKindId per unit type (2 is artillery) and artillery ticks to deploy. */
  readonly kind: ArrayLike<number>;
  readonly deploy: ArrayLike<number>;
}

/** The combat system's per-squad state the siege system reads. */
export interface SiegeSquads {
  /** 1 when routed: it does not fight. */
  readonly routed: Uint8Array;
  /** 1 when out of ammunition: it fires at half rate. */
  readonly halfRate: Uint8Array;
  /** Artillery: 1 while packed, and ticks stood still counting up to the deploy time. */
  readonly packed: Uint8Array;
  readonly deployed: Uint16Array;
}

/** Index of the nearest live enemy structure of `player` within `reach` of (x, z), or -1. */
export function nearestEnemyStructure(
  w: World,
  player: number,
  x: number,
  z: number,
  reach: number,
): number {
  const st = w.structures;
  let best = -1;
  let bestD = reach + 1;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0) continue;
    const o = st.owner[i] as number;
    if (o === player || o >= MAX_PLAYERS) continue;
    const dx = (st.posX[i] as number) - x;
    const dz = (st.posZ[i] as number) - z;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const d = isqrt(dx * dx + dz * dz);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Registers the siege system after combat damage. A routed squad does not fight, a squad out of
 * ammunition fires at half rate, a Passive squad holds fire, and artillery fires only while
 * unpacked and deployed (the same rule as its shells).
 */
export function registerSiege(sim: Sim, _e: Economy, units: SiegeUnits, squads: SiegeSquads): void {
  registerSystem(sim, 'siege', Phase.Damage, (w) => {
    const q = w.squads;
    for (let n = 0; n < w.squadOrderLen; n++) {
      const id = w.squadOrder[n] as number;
      if (id >= MAX_SQUADS || q.alive[id] === 0 || q.target[id] !== NONE) continue;
      const count = q.count[id] as number;
      const ut = q.unitType[id] as number;
      if (count === 0 || units.unarmed[ut] === 1 || squads.routed[id] === 1) continue;
      if (q.stance[id] === Stance.Passive) continue;
      if (
        units.kind[ut] === ARTILLERY &&
        (squads.packed[id] === 1 || (squads.deployed[id] as number) < (units.deploy[ut] as number))
      ) {
        continue;
      }
      const cooldown = (units.cooldown[ut] as number) * (squads.halfRate[id] === 1 ? 2 : 1);
      if (cooldown <= 0 || (w.tick + id) % cooldown !== 0) continue;
      const reach = (units.range[ut] as number) + SIEGE_PAD;
      const target = nearestEnemyStructure(
        w,
        q.owner[id] as number,
        q.centreX[id] as number,
        q.centreZ[id] as number,
        reach,
      );
      if (target < 0) continue;
      const dmg = Math.max(1, Math.trunc((count * (units.damage[ut] as number) * SIEGE_PCT) / 100));
      damageStructure(w, target, dmg);
    }
  });
}
