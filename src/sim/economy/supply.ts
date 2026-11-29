import { addSoldiers, MAX_SQUADS, MAX_STRUCTURES, type World } from '../core/world';
import { Phase, registerSystem, type Sim } from '../core/tick';
import { MAX_PLAYERS } from '../commands';
import { AMMO_TICKS, FLUX_SCALE, isComplete, squadCp, type Economy } from './economy';

/**
 * Supply (docs/02, Halden Compact mechanic 1). Structures with a supply radius project it once
 * finished; a structure is *linked* when a chain of overlapping radii (centre distance within the
 * sum of the two radii, same owner) joins it to a finished anchor that projects supply. A squad is
 * *in supply* when its centre is inside the radius of a linked structure of its owner.
 *
 * Effects, for a player who has ever had a supply source (`supplyOn`):
 * - in supply: the squad's ammunition reserve is full and it reinforces lost soldiers for Flux;
 * - out of supply: the reserve runs down for {@link AMMO_TICKS}; empty, the squad fires at half
 *   rate (every other volley is skipped through `halfRate`) and cannot reinforce.
 * A player who never had a source (every faction but the Compact, and the anchor-less test
 * scenarios) is untouched.
 *
 * The links and flags are recomputed every {@link SUPPLY_REFRESH} ticks, so cutting a Depot from
 * the chain removes supply downstream within one refresh.
 */

export const SUPPLY_REFRESH = 5;
/** Ticks between reinforcements of one squad: a soldier per 2 s. */
export const REINFORCE_TICKS = 20;
/** At most this many soldiers are added per tick across all squads (each add shifts the array). */
const MAX_REINFORCE_PER_TICK = 4;

function refreshLinks(w: World, e: Economy): number {
  const st = w.structures;
  const list = e.supplyList;
  e.linked.fill(0);
  let n = 0;
  for (let i = 0; i < st.alive.length; i++) {
    if (st.alive[i] === 0) continue;
    const kind = st.kind[i] as number;
    if (e.structAnchor[kind] === 0 || (e.structSupply[kind] as number) === 0) continue;
    if (!isComplete(w, e, i)) continue;
    e.linked[i] = 1;
    list[n++] = i;
    const o = st.owner[i] as number;
    if (o < MAX_PLAYERS) e.supplyOn[o] = 1;
  }
  for (let h = 0; h < n; h++) {
    const a = list[h] as number;
    const ra = e.structSupply[st.kind[a] as number] as number;
    for (let j = 0; j < st.alive.length; j++) {
      if (e.linked[j] === 1 || st.alive[j] === 0 || st.owner[j] !== st.owner[a]) continue;
      const rb = e.structSupply[st.kind[j] as number] as number;
      if (rb === 0 || !isComplete(w, e, j)) continue;
      const dx = (st.posX[j] as number) - (st.posX[a] as number);
      const dz = (st.posZ[j] as number) - (st.posZ[a] as number);
      const reach = ra + rb;
      if (dx * dx + dz * dz <= reach * reach) {
        e.linked[j] = 1;
        list[n++] = j;
      }
    }
  }
  return n;
}

function supplySystem(
  w: World,
  e: Economy,
  halfRate: Uint8Array | null,
  unsupplied: Uint8Array | null,
): void {
  const q = w.squads;
  if (w.tick % SUPPLY_REFRESH === 0) {
    const n = refreshLinks(w, e);
    const st = w.structures;
    for (let id = 0; id < MAX_SQUADS; id++) {
      if (q.alive[id] === 0) {
        // A destroyed squad's id is reused: its successor starts with a full reserve.
        e.ammo[id] = AMMO_TICKS;
        e.supplied[id] = 0;
        if (halfRate !== null) halfRate[id] = 0;
        if (unsupplied !== null) unsupplied[id] = 0;
      }
    }
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      const o = q.owner[id] as number;
      let inSupply = 0;
      if (o < MAX_PLAYERS && e.supplyOn[o] === 1) {
        const x = q.centreX[id] as number;
        const z = q.centreZ[id] as number;
        for (let m = 0; m < n && inSupply === 0; m++) {
          const i = e.supplyList[m] as number;
          if (st.owner[i] !== o) continue;
          const r = e.structSupply[st.kind[i] as number] as number;
          const dx = (st.posX[i] as number) - x;
          const dz = (st.posZ[i] as number) - z;
          if (dx * dx + dz * dz <= r * r) inSupply = 1;
        }
        e.ammo[id] =
          inSupply === 1 ? AMMO_TICKS : Math.max(0, (e.ammo[id] as number) - SUPPLY_REFRESH);
      } else {
        e.ammo[id] = AMMO_TICKS;
      }
      e.supplied[id] = inSupply;
      if (unsupplied !== null) {
        unsupplied[id] = o < MAX_PLAYERS && e.supplyOn[o] === 1 && inSupply === 0 ? 1 : 0;
      }
      if (halfRate !== null) {
        halfRate[id] = o < MAX_PLAYERS && e.supplyOn[o] === 1 && e.ammo[id] === 0 ? 1 : 0;
      }
    }
  }

  // Reinforcement: a squad in supply wins back a soldier now and then, for its share of the cost.
  // The scan starts at a rotating offset so the per-tick cap does not always favour the same squads.
  let added = 0;
  const len = w.squadOrderLen;
  const start = len > 0 ? w.tick % len : 0;
  for (let step = 0; step < len && added < MAX_REINFORCE_PER_TICK; step++) {
    const k = start + step < len ? start + step : start + step - len;
    const id = w.squadOrder[k] as number;
    if (e.supplied[id] === 0 || (w.tick + id) % REINFORCE_TICKS !== 0) continue;
    const o = q.owner[id] as number;
    const ut = q.unitType[id] as number;
    const full = e.unitSquad[ut] as number;
    const count = q.count[id] as number;
    if (count === 0 || count >= full) continue;
    // A reinforcement is bound by the Command Point cap like any other soldier.
    const extraCp = squadCp(e, ut, count + 1) - squadCp(e, ut, count);
    if ((e.cpUsed[o] as number) + extraCp > (e.cpCap[o] as number)) continue;
    const price = Math.trunc(((e.unitCost[ut] as number) * FLUX_SCALE) / full);
    if ((e.flux[o] as number) < price) continue;
    const got = addSoldiers(
      w,
      id,
      1,
      e.unitHp[ut] as number,
      q.centreX[id] as number,
      q.centreZ[id] as number,
    );
    if (got > 0) {
      e.flux[o] = (e.flux[o] as number) - price;
      e.cpUsed[o] = (e.cpUsed[o] as number) + extraCp;
      added++;
    }
  }
}

/**
 * Registers the supply system in the Economy phase. `halfRate` is the combat system's per-squad
 * fire gate (`Combat.halfRate`), or null when there is no combat to slow.
 */
export function registerSupply(
  sim: Sim,
  e: Economy,
  halfRate: Uint8Array | null = null,
  unsupplied: Uint8Array | null = null,
): void {
  registerSystem(sim, 'supply', Phase.Economy, (w) => supplySystem(w, e, halfRate, unsupplied));
}

/** Slots of structures currently linked to an anchor, for overlays and tests. */
export function linkedCount(e: Economy): number {
  let n = 0;
  for (let i = 0; i < MAX_STRUCTURES; i++) n += e.linked[i] as number;
  return n;
}
