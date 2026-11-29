import { moraleHit } from './morale';
import { CommandType } from '../commands';
import { isqrt } from '../core/fixed';
import { Phase, registerSystem, type Sim } from '../core/tick';
import {
  addShell,
  compactSoldiers,
  destroySquad,
  killSoldier,
  MAX_SHELLS,
  MAX_SQUADS,
  NONE,
  ORDER_RING,
  pushFx,
  removeShell,
  type World,
} from '../core/world';
import { HASH_SHIFT } from '../nav';
import type { Combat } from './targeting';
import { resetCombatState, TYPE_VS_ARMOUR } from './damage';
import { FxKind } from '../snapshot';
import { WeaponKindId } from './units';

/**
 * Shells (docs/01 section 5): the only simulated projectiles. An artillery squad that has been
 * standing still for its deploy time fires once per cooldown at its target's position as it is
 * at the moment of firing; the shell lands `flightTicks` later and hurts every soldier within the
 * blast radius, friend and foe alike. A target that walks away from the aim point is missed.
 *
 * Landing is two-phase so the spatial hash (built in the Movement phase) stays valid while it is
 * read: every landing shell first lowers hit points, and only then dead soldiers are reaped.
 * Shells run before the direct-fire damage system in the same tick for the same reason.
 */

/** Blast damage to a soldier at the centre of a shell, by distance: full at the centre, half at the rim. */
function falloffPct(d: number, radius: number): number {
  return 100 - Math.trunc((d * 50) / Math.max(1, radius));
}

/** Registers deploy tracking, firing and landing, ahead of the damage system. */
export function registerShells(sim: Sim, c: Combat): void {
  registerSystem(sim, 'shells', Phase.Damage, (w) => shellSystem(w, c));
}

export function shellSystem(w: World, c: Combat): void {
  land(w, c);
  fire(w, c);
}

function land(w: World, c: Combat): void {
  const sh = w.shells;
  const s = w.soldiers;
  const q = w.squads;
  const h = c.mv.hash;
  let hit = false;
  for (let i = 0; i < MAX_SHELLS; i++) {
    if (sh.alive[i] === 0) continue;
    const left = (sh.ticksLeft[i] as number) - 1;
    if (left > 0) {
      sh.ticksLeft[i] = left;
      continue;
    }
    const ut = sh.kind[i] as number;
    const radius = c.units.blast[ut] as number;
    const dmg = c.units.damage[ut] as number;
    const type = c.units.damageType[ut] as number;
    const x = sh.targetX[i] as number;
    const z = sh.targetZ[i] as number;
    removeShell(w, i);
    pushFx(
      w,
      FxKind.ShellImpact,
      sh.owner[i] as number,
      NONE,
      Math.trunc((radius * 10) / 256),
      x,
      z,
    );
    const c0 = Math.max(0, Math.min(h.cols - 1, (x - radius) >> HASH_SHIFT));
    const c1 = Math.max(0, Math.min(h.cols - 1, (x + radius) >> HASH_SHIFT));
    const r0 = Math.max(0, Math.min(h.rows - 1, (z - radius) >> HASH_SHIFT));
    const r1 = Math.max(0, Math.min(h.rows - 1, (z + radius) >> HASH_SHIFT));
    const r2 = radius * radius;
    for (let r = r0; r <= r1; r++) {
      for (let col = c0; col <= c1; col++) {
        const cell = r * h.cols + col;
        const end = h.cellStart[cell + 1] as number;
        for (let k = h.cellStart[cell] as number; k < end; k++) {
          const j = h.items[k] as number;
          const sq = s.squad[j] as number;
          if (sq === NONE || q.alive[sq] === 0) continue;
          const dx = (s.posX[j] as number) - x;
          const dz = (s.posZ[j] as number) - z;
          const d2 = dx * dx + dz * dz;
          if (d2 > r2) continue;
          const arm = c.units.armour[q.unitType[sq] as number] as number;
          let d = dmg * (TYPE_VS_ARMOUR[type]?.[arm] ?? 100);
          d = Math.trunc((d * falloffPct(isqrt(d2), radius)) / 100);
          d = Math.max(1, Math.trunc(d / 100));
          s.hp[j] = Math.max(0, (s.hp[j] as number) - d);
          hit = true;
          c.shellHit[sq] = 1;
          c.shellX[sq] = x;
          c.shellZ[sq] = z;
        }
      }
    }
  }
  if (hit) reap(w, c);
}

/** Kills every soldier at zero hit points and destroys squads left empty. */
function reap(w: World, c: Combat): void {
  const q = w.squads;
  const s = w.soldiers;
  let doomed = 0;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const first = q.first[id] as number;
    const before = q.count[id] as number;
    for (let i = first + before - 1; i >= first; i--) {
      if (s.hp[i] === 0) {
        pushFx(
          w,
          FxKind.Death,
          q.owner[id] as number,
          NONE,
          0,
          s.posX[i] as number,
          s.posZ[i] as number,
        );
        killSoldier(w, i);
      }
    }
    if ((q.count[id] as number) === 0) c.doomed[doomed++] = id;
    else if (c.shellHit[id] === 1) {
      // Bombardment shakes a squad even when nobody dies; shells have no arc.
      moraleHit(
        w,
        c,
        id,
        0,
        before - (q.count[id] as number),
        c.shellX[id] as number,
        c.shellZ[id] as number,
      );
    }
    c.shellHit[id] = 0;
  }
  for (let k = 0; k < doomed; k++) {
    const id = c.doomed[k] as number;
    if (q.alive[id] === 1) {
      destroySquad(w, id);
      resetCombatState(c, id);
    }
  }
  compactSoldiers(w);
}

function fire(w: World, c: Combat): void {
  const q = w.squads;
  const u = c.units;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    const ut = q.unitType[id] as number;
    if (u.kind[ut] !== WeaponKindId.artillery) continue;
    // Deploying: counts up while the squad stands still, and resets when it has somewhere to go.
    // A Hold order stays queued while the squad stands: only an order that moves it undeploys it.
    const moving =
      (q.orderLen[id] as number) > 0 &&
      q.orderKind[id * ORDER_RING + (q.orderHead[id] as number)] !== CommandType.Hold;
    if (moving) {
      c.deployed[id] = 0;
      continue;
    }
    if (c.packed[id] === 1) {
      c.deployed[id] = 0;
      continue;
    }
    const dep = u.deploy[ut] as number;
    if ((c.deployed[id] as number) < dep) {
      c.deployed[id] = (c.deployed[id] as number) + 1;
      continue;
    }
    const t = q.target[id] as number;
    if (t === NONE || t >= MAX_SQUADS || q.alive[t] === 0 || (q.count[t] as number) === 0) continue;
    const cd = u.cooldown[ut] as number;
    if ((w.tick + id) % cd !== 0) continue;
    if (c.halfRate[id] === 1 && (Math.trunc((w.tick + id) / cd) & 1) === 1) continue;
    const ax = q.centreX[id] as number;
    const az = q.centreZ[id] as number;
    const tx = q.centreX[t] as number;
    const tz = q.centreZ[t] as number;
    const dx = tx - ax;
    const dz = tz - az;
    const d = isqrt(dx * dx + dz * dz);
    if (d < (u.minRange[ut] as number) || d > (u.range[ut] as number)) continue;
    pushFx(
      w,
      FxKind.ShellLaunch,
      q.owner[id] as number,
      id,
      u.flight[ut] as number,
      ax,
      az,
      tx,
      tz,
    );
    addShell(w, ut, q.owner[id] as number, ax, az, tx, tz, Math.max(1, u.flight[ut] as number));
  }
}
