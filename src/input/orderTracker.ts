import { MAX_SQUADS, type SquadTable } from './squadTable';

/**
 * What the player has ordered each squad to do, tracked on the main thread so order lines and
 * markers appear the moment an order is given, before it has round-tripped through the worker
 * (docs/05 section 5). The sim stays the authority: this only drives drawing.
 *
 * The snapshot carries soldiers only, so arrival is inferred: an order is dropped when its
 * squad reaches it, or has stood still for STILL_TICKS ticks (it stops short when a
 * group order spreads the goals out, or the path is blocked).
 */

/** Order kinds the overlay colours differently. */
export const OrderKind = { Move: 0, AttackMove: 1, Retreat: 2, Face: 3 } as const;
export type OrderKindId = (typeof OrderKind)[keyof typeof OrderKind];

/** The sim's order ring holds eight; a ninth queued order is refused there, so stop at eight. */
export const MAX_TRACKED_ORDERS = 8;
export const ARRIVE_M = 4;
const STILL_TICKS = 12; // 1.2 s of game time
const STILL_M = 0.05;
/** Close to its goal a squad shuffles into formation or fights; a slow drift there counts as still. */
const SETTLE_M = 0.25;
const SETTLE_NEAR_M = 2 * ARRIVE_M;
/**
 * A squad's soldiers trail its centre, and a scripted or queued follow-up order can send the squad
 * on again the tick it arrives, so the soldiers' centroid may come no closer than this and then
 * turn away. Having been this near and then moved this much farther off counts as arrived.
 */
const PASSED_NEAR_M = 10;
const PASSED_AWAY_M = 3;
/**
 * The last resort: a squad that has made no real progress toward the goal for this many ticks
 * of advancing time (about 30 s at 1x) is on some other errand, whatever the soldiers' centroid
 * does. A scripted order the main thread never hears about can send a squad away from a goal it
 * only came within a few metres of, and an order line must not outlive that.
 */
const STALE_TICKS = 300;
const PROGRESS_M = 2;
const FAR = 1e9;

export interface OrderTracker {
  /** Bumps whenever the tracked orders change, so the overlay knows to redraw. */
  readonly version: number;
  record(ids: readonly number[], kind: OrderKindId, x: number, z: number, queued: boolean): void;
  /** Hold: the squad stands where it is. */
  stop(ids: readonly number[]): void;
  /** Number of orders tracked for the squad. */
  length(id: number): number;
  kind(id: number, i: number): OrderKindId;
  x(id: number, i: number): number;
  z(id: number, i: number): number;
  /** Drops orders that are done and squads that are gone. Call once per snapshot. */
  onSnapshot(table: SquadTable, tick: number): void;
  clear(): void;
}

export function createOrderTracker(): OrderTracker {
  const len = new Uint8Array(MAX_SQUADS);
  const kinds = new Uint8Array(MAX_SQUADS * MAX_TRACKED_ORDERS);
  const xs = new Float32Array(MAX_SQUADS * MAX_TRACKED_ORDERS);
  const zs = new Float32Array(MAX_SQUADS * MAX_TRACKED_ORDERS);
  const lastX = new Float32Array(MAX_SQUADS);
  const lastZ = new Float32Array(MAX_SQUADS);
  const still = new Uint8Array(MAX_SQUADS);
  /** Closest the squad has come to its front order's goal. */
  const closest = new Float32Array(MAX_SQUADS).fill(FAR);
  /** Distance to the front goal when it last got at least PROGRESS_M nearer, and snapshots since. */
  const mark = new Float32Array(MAX_SQUADS).fill(FAR);
  const idle = new Uint16Array(MAX_SQUADS);
  let version = 0;
  let lastTick = -1;

  function dropFront(id: number): void {
    const n = len[id] as number;
    const base = id * MAX_TRACKED_ORDERS;
    for (let i = 1; i < n; i++) {
      kinds[base + i - 1] = kinds[base + i] as number;
      xs[base + i - 1] = xs[base + i] as number;
      zs[base + i - 1] = zs[base + i] as number;
    }
    len[id] = n - 1;
    still[id] = 0;
    closest[id] = FAR;
    mark[id] = FAR;
    idle[id] = 0;
    version++;
  }

  return {
    get version() {
      return version;
    },
    record(ids, kind, x, z, queued) {
      for (const id of ids) {
        if (id < 0 || id >= MAX_SQUADS) continue;
        if (!queued) len[id] = 0;
        const n = len[id] as number;
        if (n >= MAX_TRACKED_ORDERS) continue;
        const at = id * MAX_TRACKED_ORDERS + n;
        kinds[at] = kind;
        xs[at] = x;
        zs[at] = z;
        len[id] = n + 1;
        still[id] = 0;
        if (n === 0) {
          closest[id] = FAR;
          mark[id] = FAR;
          idle[id] = 0;
        }
      }
      version++;
    },
    stop(ids) {
      for (const id of ids) if (id >= 0 && id < MAX_SQUADS) len[id] = 0;
      version++;
    },
    length: (id) => len[id] as number,
    kind: (id, i) => kinds[id * MAX_TRACKED_ORDERS + i] as OrderKindId,
    x: (id, i) => xs[id * MAX_TRACKED_ORDERS + i] as number,
    z: (id, i) => zs[id * MAX_TRACKED_ORDERS + i] as number,
    onSnapshot(table, tick) {
      // A paused sim keeps sending snapshots of a standing squad; only advancing time counts as still.
      // Time is counted in sim ticks, not snapshots: the host sends one snapshot for however many ticks
      // were due, so on a slow device or at x2 a snapshot count would stretch the thresholds in game time.
      const dt = lastTick < 0 ? (tick > 0 ? 1 : 0) : Math.max(0, tick - lastTick);
      const advanced = dt > 0;
      lastTick = tick;
      for (let id = 0; id < MAX_SQUADS; id++) {
        if (len[id] === 0) continue;
        if (!table.has(id)) {
          len[id] = 0;
          version++;
          continue;
        }
        const cx = table.centreX(id);
        const cz = table.centreZ(id);
        const moved = Math.hypot(cx - (lastX[id] as number), cz - (lastZ[id] as number));
        lastX[id] = cx;
        lastZ[id] = cz;
        const base = id * MAX_TRACKED_ORDERS;
        const dist = Math.hypot(cx - (xs[base] as number), cz - (zs[base] as number));
        const near = dist <= ARRIVE_M;
        if (dist < (closest[id] as number)) closest[id] = dist;
        const passed =
          (closest[id] as number) <= PASSED_NEAR_M &&
          dist >= (closest[id] as number) + PASSED_AWAY_M;
        if (moved >= (dist <= SETTLE_NEAR_M ? SETTLE_M : STILL_M)) still[id] = 0;
        else if (advanced) still[id] = Math.min(255, (still[id] as number) + dt);
        if (dist < (mark[id] as number) - PROGRESS_M) {
          mark[id] = dist;
          idle[id] = 0;
        } else if (advanced) idle[id] = Math.min(65535, (idle[id] as number) + dt);
        const stale = (idle[id] as number) >= STALE_TICKS;
        if (near || passed || stale || (still[id] as number) >= STILL_TICKS) dropFront(id);
      }
    },
    clear() {
      len.fill(0);
      version++;
    },
  };
}
