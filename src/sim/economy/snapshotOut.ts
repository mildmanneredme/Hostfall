import { StructureFlag, type SnapshotWriter } from '../snapshot';
import type { World } from '../core/world';
import { MAX_STRUCTURES } from '../core/world';
import { isComplete, type Economy } from './economy';

/**
 * Writes every live structure into the snapshot's structure section, in ascending id: position in
 * metres, kind, owner, hit points and build progress as percents, and flags (complete, linked to
 * the supply net, producing). Call after `writeWorldSnapshot` (the events must be written first)
 * and before `writer.finish()`. Allocation-free. Returns the number written.
 */
export function writeStructureSnapshot(w: World, e: Economy, writer: SnapshotWriter): number {
  const st = w.structures;
  let written = 0;
  for (let i = 0; i < MAX_STRUCTURES; i++) {
    if (st.alive[i] === 0) continue;
    const kind = st.kind[i] as number;
    const maxHp = e.structHp[kind] as number;
    const need = e.structBuild[kind] as number;
    const complete = isComplete(w, e, i);
    let flags = 0;
    if (complete) flags |= StructureFlag.Complete;
    if (e.linked[i] === 1) flags |= StructureFlag.Linked;
    if ((e.queueLen[i] as number) > 0) flags |= StructureFlag.Producing;
    const ok = writer.addStructure(
      i,
      kind,
      st.owner[i] as number,
      (st.posX[i] as number) / 256,
      (st.posZ[i] as number) / 256,
      flags,
      maxHp > 0 ? Math.trunc(((st.hp[i] as number) * 100) / maxHp) : 0,
      complete || need <= 0 ? 100 : Math.trunc(((st.progress[i] as number) * 100) / need),
    );
    if (!ok) break;
    written++;
  }
  return written;
}
