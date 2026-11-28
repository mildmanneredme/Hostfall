import { CommandType } from '../commands';
import { cos, hypot, headingOf, idiv, sin } from '../core/fixed';
import { ORDER_RING, type World } from '../core/world';

/**
 * Placeholder movement until M3 brings pathfinding: a squad walks in a straight line to the
 * target of its front Move order at a fixed speed, its soldiers hold a 10-wide grid around
 * the squad centre, rotated to the squad's facing. Integer arithmetic only.
 */

/** Squad speed in Q8 metres per tick (4 m/s at 10 Hz). */
export const SIMPLE_SPEED = 102;
const SPACING = 461; // 1.8 m in Q8
const COLS = 10;
const IDLE = 0;
const WALK = 1;

export function simpleMoveSystem(w: World): void {
  const q = w.squads;
  const s = w.soldiers;
  for (let n = 0; n < w.squadOrderLen; n++) {
    const id = w.squadOrder[n] as number;
    let moving = 0;
    if ((q.orderLen[id] as number) > 0) {
      const at = id * ORDER_RING + (q.orderHead[id] as number);
      if (q.orderKind[at] === CommandType.Move) {
        const dx = (q.orderX[at] as number) - (q.centreX[id] as number);
        const dz = (q.orderZ[at] as number) - (q.centreZ[id] as number);
        const dist = hypot(dx, dz);
        if (dist <= SIMPLE_SPEED) {
          q.centreX[id] = q.orderX[at] as number;
          q.centreZ[id] = q.orderZ[at] as number;
          q.orderHead[id] = ((q.orderHead[id] as number) + 1) % ORDER_RING;
          q.orderLen[id] = (q.orderLen[id] as number) - 1;
        } else {
          q.centreX[id] = (q.centreX[id] as number) + idiv(dx * SIMPLE_SPEED, dist);
          q.centreZ[id] = (q.centreZ[id] as number) + idiv(dz * SIMPLE_SPEED, dist);
          q.facing[id] = headingOf(dx, dz);
          moving = 1;
        }
      }
    }
    const facing = q.facing[id] as number;
    const c = cos(facing); // Q16
    const sn = sin(facing);
    const cx = q.centreX[id] as number;
    const cz = q.centreZ[id] as number;
    const first = q.first[id] as number;
    const end = first + (q.count[id] as number);
    const anim = moving === 1 ? WALK : IDLE;
    for (let i = first; i < end; i++) {
      const k = s.slot[i] as number;
      const gx = ((k % COLS) * 2 - (COLS - 1)) * (SPACING >> 1);
      const gz = (Math.floor(k / COLS) * 2 - (COLS - 1)) * (SPACING >> 1);
      // Same rotation as the unit shader: x = c*gx - s*gz, z = s*gx + c*gz (Q16 trig).
      s.posX[i] = cx + ((c * gx - sn * gz) >> 16);
      s.posZ[i] = cz + ((sn * gx + c * gz) >> 16);
      s.heading[i] = facing;
      s.animState[i] = anim;
    }
  }
}
