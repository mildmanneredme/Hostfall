import { CommandType, Stance } from '../commands';
import { Formation } from '../nav/formation';
import { CellClass } from '../../data/maps';
import { angleDiff, headingOf, isqrt } from '../core/fixed';
import {
  compactSoldiers,
  destroySquad,
  killSoldier,
  NONE,
  ORDER_RING,
  pushFx,
  type World,
} from '../core/world';
import { heightAt } from '../nav';
import type { Combat } from './targeting';
import { FxKind } from '../snapshot';
import { BRACE_FRONT_PCT, VOLLEY_DAMAGE_PCT, VOLLEY_MORALE } from './abilities';
import { moraleHit } from './morale';
import { WeaponKindId } from './units';

/**
 * Damage resolution (docs/01 section 5, steps 2 to 4). Each squad with a living target attacks
 * once every `cooldownTicks` ticks (staggered by squad id). The attack is
 * `soldiersInContact x weaponDamage`, scaled by the modifiers in the design doc's order (damage
 * type versus armour, arc, cover, high ground, veterancy), then spent on the target's soldiers
 * nearest the attacker first, so hit points are lost gradually and deaths are visible.
 *
 * A soldier is in contact when it is within weapon range of a living soldier of the target. A
 * melee squad can use at most two attackers per defender (a front has only so much room). Faction
 * state (morale, wither, heat) joins the chain in M7. Artillery is resolved by shells (M5-T4).
 */

/** Damage percent by [damage type][armour class] (docs/01 "Damage and armour"). */
export const TYPE_VS_ARMOUR: readonly (readonly number[])[] = [
  [100, 50, 25], // pierce: light, plated, massive
  [75, 100, 75], // crush
  [125, 75, 100], // burn
];
/** Arc percents: front, flank, rear. */
export const ARC_PCT = [100, 125, 150] as const;
export const Arc = { Front: 0, Flank: 1, Rear: 2 } as const;
/** The front arc is 180 degrees (a quarter turn each side) and the rear arc 90 degrees. */
export const FRONT_HALF_ARC = 16_384;
export const REAR_HALF_ARC = 8_192;
/** Cover cuts ranged damage by 40%. */
export const COVER_RANGED_PCT = 60;
/** The attacker must stand this much higher than the target (Q8, 2 m) to have the high ground. */
export const HIGH_GROUND_Q8 = 512;
/** High ground: ranged weapons reach 20% farther and hit 10% harder. */
export const HIGH_GROUND_RANGE_PCT = 120;
export const HIGH_GROUND_DAMAGE_PCT = 110;
/** Veterancy: damage dealt needed for each rank, and the damage bonus per rank. */
export const VET_THRESHOLDS = [0, 400, 1200, 3000] as const;
export const VET_DAMAGE_PCT_PER_RANK = 5;
/** Doctrine: a Column fights at 60% and a Square (the Ring formation) at 50% (docs/02). */
export const COLUMN_DAMAGE_PCT = 60;
export const SQUARE_DAMAGE_PCT = 50;
/** Melee attackers that can reach one defender. */
export const MELEE_PER_DEFENDER = 2;

export function vetRank(xp: number): number {
  let r = 0;
  for (let i = 1; i < VET_THRESHOLDS.length; i++) if (xp >= (VET_THRESHOLDS[i] as number)) r = i;
  return r;
}

/** Which arc of the target the attacker is in, from the target's facing and the bearing to the attacker. */
export function arcOf(targetFacing: number, bearingToAttacker: number, formation: number): number {
  // A Square (Ring) has no flanks and no rear: every hit lands on its front.
  if (formation === Formation.Ring) return Arc.Front;
  const off = Math.abs(angleDiff(targetFacing, bearingToAttacker));
  if (off <= FRONT_HALF_ARC) return Arc.Front;
  // A blob has no rear: a hit from behind counts as a flank.
  if (off >= 32_768 - REAR_HALF_ARC) {
    return formation === Formation.Blob ? Arc.Flank : Arc.Rear;
  }
  return Arc.Flank;
}

export interface Mods {
  damageType: number;
  armour: number;
  arc: number;
  /** Target squad centre is in cover and the weapon is ranged. */
  cover: boolean;
  /** Attacker has the high ground and the weapon is ranged. */
  highGround: boolean;
  rank: number;
  /** Attacker's formation: Column fights poorly and a Square (Ring) at half strength. */
  formation?: number;
  /** The target is braced and the hit lands on its front arc. */
  braced?: boolean;
  /** The attacker's squad has a volley loaded. */
  volley?: boolean;
}

/**
 * Total damage of one attack: `contacts` soldiers each doing `weaponDamage`, times the
 * modifiers in order, with integer percent steps on a x100 base so rounding stays small.
 * At least 1 when anyone is in contact.
 */
export function attackDamage(contacts: number, weaponDamage: number, m: Mods): number {
  if (contacts <= 0) return 0;
  let d = contacts * weaponDamage * 100;
  d = Math.trunc((d * (TYPE_VS_ARMOUR[m.damageType]?.[m.armour] ?? 100)) / 100);
  d = Math.trunc((d * (ARC_PCT[m.arc] ?? 100)) / 100);
  if (m.cover) d = Math.trunc((d * COVER_RANGED_PCT) / 100);
  if (m.highGround) d = Math.trunc((d * HIGH_GROUND_DAMAGE_PCT) / 100);
  d = Math.trunc((d * (100 + VET_DAMAGE_PCT_PER_RANK * m.rank)) / 100);
  if (m.formation === Formation.Column) d = Math.trunc((d * COLUMN_DAMAGE_PCT) / 100);
  else if (m.formation === Formation.Ring) d = Math.trunc((d * SQUARE_DAMAGE_PCT) / 100);
  if (m.braced) d = Math.trunc((d * BRACE_FRONT_PCT) / 100);
  if (m.volley) d = Math.trunc((d * VOLLEY_DAMAGE_PCT) / 100);
  return Math.max(1, Math.trunc(d / 100));
}

/** Scratch marker: this target soldier has been spent on already. */
const DONE = 0x7fffffff;

export function damageSystem(w: World, c: Combat): void {
  const q = w.squads;
  const s = w.soldiers;
  const u = c.units;
  let doomed = 0;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const t = q.target[id] as number;
    if (t === NONE || q.alive[t] === 0) continue;
    const ac = q.count[id] as number;
    const tc = q.count[t] as number;
    if (ac === 0 || tc === 0) continue;
    const ut = q.unitType[id] as number;
    if (u.kind[ut] === WeaponKindId.artillery || c.routed[id] === 1) continue;
    const cd = u.cooldown[ut] as number;
    if ((w.tick + id) % cd !== 0) continue;
    if (c.halfRate[id] === 1 && (Math.trunc((w.tick + id) / cd) & 1) === 1) continue;

    const ranged = u.kind[ut] === WeaponKindId.ranged;
    const ax = q.centreX[id] as number;
    const az = q.centreZ[id] as number;
    const tx = q.centreX[t] as number;
    const tz = q.centreZ[t] as number;
    const high =
      ranged &&
      c.heights !== null &&
      heightAt(c.heights, ax, az) - heightAt(c.heights, tx, tz) >= HIGH_GROUND_Q8;
    const reach = high
      ? Math.trunc(((u.range[ut] as number) * HIGH_GROUND_RANGE_PCT) / 100)
      : (u.range[ut] as number);
    const reach2 = reach * reach;

    // Contacts: attackers with a living target soldier within reach.
    const af = q.first[id] as number;
    const tf = q.first[t] as number;
    let contacts = 0;
    for (let i = af; i < af + ac; i++) {
      const px = s.posX[i] as number;
      const pz = s.posZ[i] as number;
      for (let j = tf; j < tf + tc; j++) {
        const dx = (s.posX[j] as number) - px;
        const dz = (s.posZ[j] as number) - pz;
        if (dx * dx + dz * dz <= reach2) {
          contacts++;
          break;
        }
      }
    }
    if (contacts === 0) continue;
    // In contact: stand and fight, unless the squad is kiting, retreating or following a player move.
    const len = q.orderLen[id] as number;
    const front =
      len > 0 ? (q.orderKind[id * ORDER_RING + (q.orderHead[id] as number)] as number) : -1;
    if (
      q.stance[id] !== Stance.Skirmish &&
      (len === 0 || front === CommandType.AttackMove || c.pursuing[id] === 1)
    ) {
      c.mv.haltUntil[id] = w.tick + cd + 2;
      const at = id * ORDER_RING + (q.orderHead[id] as number);
      c.mv.haltKind[id] = len > 0 ? front : 255;
      c.mv.haltX[id] = len > 0 ? (q.orderX[at] as number) : 0;
      c.mv.haltZ[id] = len > 0 ? (q.orderZ[at] as number) : 0;
    }
    if (!ranged && contacts > tc * MELEE_PER_DEFENDER) contacts = tc * MELEE_PER_DEFENDER;

    const cover = ranged && inCover(c, tx, tz);
    const arc = arcOf(q.facing[t] as number, headingOf(ax - tx, az - tz), q.formation[t] as number);
    // A battle line covers its own flanks (docs/02 Compact mechanic 3).
    const arcSeen = arc === Arc.Flank && c.battle[t] === 1 ? Arc.Front : arc;
    const volley = c.volleyLoaded[id] === 1;
    let pool = attackDamage(contacts, u.damage[ut] as number, {
      damageType: u.damageType[ut] as number,
      armour: u.armour[q.unitType[t] as number] as number,
      arc: arcSeen,
      cover,
      highGround: high,
      rank: q.vet[id] as number,
      formation: q.formation[id] as number,
      braced: c.braced[t] === 1 && arcSeen === Arc.Front,
      volley: volley,
    });
    const dealt = pool;
    if (ranged) pushFx(w, FxKind.Shot, q.owner[id] as number, id, dealt, ax, az, tx, tz);
    pushFx(w, FxKind.Hit, q.owner[id] as number, id, dealt, tx, tz);

    // Spend it on the soldiers nearest the attacker, one at a time.
    const d2 = c.scratch;
    for (let j = 0; j < tc; j++) {
      const dx = (s.posX[tf + j] as number) - ax;
      const dz = (s.posZ[tf + j] as number) - az;
      d2[j] = isqrt(dx * dx + dz * dz);
    }
    let left = tc;
    while (pool > 0 && left > 0) {
      let best = -1;
      let bestD = DONE;
      for (let j = 0; j < tc; j++) {
        const dj = d2[j] as number;
        if (dj < bestD) {
          bestD = dj;
          best = j;
        }
      }
      if (best < 0) break;
      d2[best] = DONE;
      const idx = tf + best;
      const hp = s.hp[idx] as number;
      if (pool >= hp) {
        pool -= hp;
        // killSoldier swaps the last live soldier into this slot: carry its distance along.
        const lastLive = tf + left - 1;
        if (idx !== lastLive) {
          d2[best] = d2[left - 1] as number;
          d2[left - 1] = DONE;
        }
        pushFx(
          w,
          FxKind.Death,
          q.owner[t] as number,
          id,
          0,
          s.posX[idx] as number,
          s.posZ[idx] as number,
        );
        killSoldier(w, idx);
        left--;
      } else {
        s.hp[idx] = hp - pool;
        pool = 0;
      }
    }
    moraleHit(w, c, t, arcSeen, tc - (q.count[t] as number), ax, az, volley ? VOLLEY_MORALE : 0);
    if (volley) c.volleyLoaded[id] = 0;
    c.xp[id] = (c.xp[id] as number) + (dealt - pool);
    q.vet[id] = vetRank(c.xp[id] as number);
    if ((q.count[t] as number) === 0) c.doomed[doomed++] = t;
  }
  // Destroy emptied squads after the loop: it edits the squad order being walked above.
  for (let k = 0; k < doomed; k++) {
    const t = c.doomed[k] as number;
    if (q.alive[t] === 1) {
      destroySquad(w, t);
      resetCombatState(c, t);
    }
  }
  compactSoldiers(w);
}

/** A destroyed squad's id can be reused: its combat state must not carry over. */
export function resetCombatState(c: Combat, id: number): void {
  c.xp[id] = 0;
  c.pursuing[id] = 0;
  c.deployed[id] = 0;
  c.moraleLost[id] = 0;
  c.routed[id] = 0;
  c.lastHit[id] = 0;
  c.battle[id] = 0;
  c.host[id] = NONE;
  c.escorted[id] = 0;
  c.unsupplied[id] = 0;
  c.braced[id] = 0;
  c.packed[id] = 0;
  c.volleyReady[id] = 0;
  c.volleyLoaded[id] = 0;
  c.volleyUntil[id] = 0;
}

function inCover(c: Combat, x: number, z: number): boolean {
  const g = c.mv.grid;
  const cell = g.cellM * 256;
  const cx = Math.floor(x / cell);
  const cz = Math.floor(z / cell);
  if (cx < 0 || cz < 0 || cx >= g.cells || cz >= g.cells) return false;
  return g.cls[cz * g.cells + cx] === CellClass.Cover;
}
