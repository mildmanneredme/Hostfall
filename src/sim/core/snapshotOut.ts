import type { SnapshotWriter } from '../snapshot';
import type { World } from './world';

/** Largest unit type id the snapshot writer sweeps (types are small integers). */
export const MAX_UNIT_TYPES = 16;

/**
 * Writes every live soldier into `writer` sorted by unit type (architecture doc 4.5):
 * one sweep of the squads per type, so soldiers of a squad stay contiguous. Positions
 * go out as metres. Fresh flags are left as they are; the caller clears them with
 * `clearFreshFlags` once the snapshot is actually delivered. Allocation-free. `typeMap`, when given,
 * turns a squad's unit type into the type id the snapshot carries (the renderer's), and the
 * soldiers are sorted by that id.
 * Returns the number of soldiers written.
 */
export function writeWorldSnapshot(
  w: World,
  writer: SnapshotWriter,
  typeMap: Uint8Array | null = null,
): number {
  const s = w.soldiers;
  const q = w.squads;
  writer.begin(w.tick);
  let written = 0;
  for (let type = 0; type < MAX_UNIT_TYPES; type++) {
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      const sim = q.unitType[id] as number;
      if ((typeMap !== null ? ((typeMap[sim] as number | undefined) ?? sim) : sim) !== type)
        continue;
      const first = q.first[id] as number;
      const end = first + (q.count[id] as number);
      const owner = q.owner[id] as number;
      for (let i = first; i < end; i++) {
        const ok = writer.addSoldier(
          (s.posX[i] as number) / 256,
          (s.posZ[i] as number) / 256,
          s.heading[i] as number,
          type,
          id,
          s.animState[i] as number,
          s.animSeed[i] as number,
          owner,
          s.flags[i] as number,
          s.uid[i] as number,
        );
        if (!ok) return written;
        written++;
      }
    }
  }
  const f = w.fx;
  for (let i = 0; i < f.count; i++) {
    if (
      !writer.addFx(
        f.kind[i] as number,
        f.owner[i] as number,
        f.squad[i] as number,
        f.arg[i] as number,
        (f.x[i] as number) / 256,
        (f.z[i] as number) / 256,
        (f.x2[i] as number) / 256,
        (f.z2[i] as number) / 256,
      )
    )
      break;
  }
  f.count = 0;
  return written;
}
