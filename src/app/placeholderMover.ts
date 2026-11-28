import { FLAG_FRESH, MAX_SOLDIERS, type SnapshotWriter } from '../sim/snapshot';

/**
 * Throwaway main-thread mover for the M1 render spike. It fills the same snapshot format
 * the simulation worker will produce from M2, so the renderer never knows the difference.
 * Squads of `SQUAD_SIZE` march back and forth in grid formations. Not game rules; delete
 * in M2-T4 when the worker sim takes over.
 */
const SQUAD_SIZE = 100;
const SPACING = 1.8;
const UNIT_TYPES = 4;
const TEAMS = 2;
const SPEED = 4; // metres per second
const TICK_SECONDS = 0.1;

function triangle(value: number, low: number, high: number): number {
  const span = high - low;
  const m = (((value - low) % (2 * span)) + 2 * span) % (2 * span);
  return low + (m < span ? m : 2 * span - m);
}

export interface PlaceholderMover {
  readonly soldiers: number;
  /** Writes snapshot number `tick` into `writer` (10 Hz). */
  write(writer: SnapshotWriter, tick: number): void;
}

export function createPlaceholderMover(soldiers: number, mapSize: number): PlaceholderMover {
  const squads = Math.min(
    Math.floor(MAX_SOLDIERS / SQUAD_SIZE),
    Math.max(0, Math.round(soldiers / SQUAD_SIZE)),
  );
  const lo = 30;
  const hi = mapSize - 30;
  const startX = new Float64Array(squads);
  const startZ = new Float64Array(squads);
  const dirX = new Float64Array(squads);
  const dirZ = new Float64Array(squads);
  for (let s = 0; s < squads; s++) {
    // R2 low-discrepancy spread over the map, headings spread around the circle.
    startX[s] = lo + ((0.5 + s * 0.7548776662) % 1) * (hi - lo);
    startZ[s] = lo + ((0.5 + s * 0.569840291) % 1) * (hi - lo);
    const angle = s * 2.399963;
    dirX[s] = Math.cos(angle) * SPEED;
    dirZ[s] = Math.sin(angle) * SPEED;
  }
  const total = squads * SQUAD_SIZE;

  return {
    soldiers: total,
    write(writer, tick) {
      const t = tick * TICK_SECONDS;
      writer.begin(tick);
      for (let type = 0; type < UNIT_TYPES; type++) {
        for (let s = type; s < squads; s += UNIT_TYPES) {
          const cx = triangle(startX[s]! + dirX[s]! * t, lo, hi);
          const cz = triangle(startZ[s]! + dirZ[s]! * t, lo, hi);
          const nx = triangle(startX[s]! + dirX[s]! * (t + 0.1), lo, hi);
          const nz = triangle(startZ[s]! + dirZ[s]! * (t + 0.1), lo, hi);
          // Heading 0 faces -z; brads increase clockwise seen from above.
          const heading =
            (((Math.round((Math.atan2(nx - cx, -(nz - cz)) / (2 * Math.PI)) * 65536) % 65536) +
              65536) %
              65536) >>>
            0;
          const c = Math.cos((heading / 65536) * 2 * Math.PI);
          const sn = Math.sin((heading / 65536) * 2 * Math.PI);
          const owner = s % TEAMS;
          // Squads cycle through idle, attack and walk so every clip is exercised.
          const phase = (Math.floor(t / 6) + s) % 4;
          const anim = phase === 0 ? 0 : phase === 1 ? 2 : 1;
          for (let k = 0; k < SQUAD_SIZE; k++) {
            const gx = ((k % 10) - 4.5) * SPACING;
            const gz = (Math.floor(k / 10) - 4.5) * SPACING;
            // Rotate the formation grid with the squad heading.
            const x = cx + gx * c - gz * sn;
            const z = cz + gx * sn + gz * c;
            // uid is stable per soldier; every soldier is fresh in the very first snapshot.
            const uid = s * SQUAD_SIZE + k;
            writer.addSoldier(
              x,
              z,
              heading,
              type,
              s,
              anim,
              (k * 37) & 255,
              owner,
              tick === 0 ? FLAG_FRESH : 0,
              uid,
            );
          }
        }
      }
      writer.finish();
    },
  };
}
