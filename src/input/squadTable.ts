import type { SnapshotReader } from '../sim/snapshot';

/** Squad id space (architecture doc 4.2). Ids are stable for a match. */
export const MAX_SQUADS = 1024;

/**
 * What picking and selection know about every squad in the last snapshot: bounds, owner, unit
 * type and strength. Rebuilt from each snapshot in one pass; tables are allocated once, so a
 * snapshot at 10,000 soldiers costs a loop and no garbage.
 */
export class SquadTable {
  readonly minX = new Float32Array(MAX_SQUADS);
  readonly maxX = new Float32Array(MAX_SQUADS);
  readonly minZ = new Float32Array(MAX_SQUADS);
  readonly maxZ = new Float32Array(MAX_SQUADS);
  readonly owner = new Uint8Array(MAX_SQUADS);
  readonly unitType = new Uint16Array(MAX_SQUADS);
  readonly count = new Uint16Array(MAX_SQUADS);
  /** Squad ids present in the last snapshot, ascending; the first `present` entries are valid. */
  readonly active = new Uint16Array(MAX_SQUADS);
  present = 0;
  /** Counts snapshots applied, so consumers can tell when the table changed. */
  version = 0;

  private readonly stamp = new Uint32Array(MAX_SQUADS);
  private generation = 1;

  update(reader: SnapshotReader): void {
    this.generation = (this.generation + 1) >>> 0 || 1;
    this.present = 0;
    const g = this.generation;
    const n = reader.soldierCount;
    for (let i = 0; i < n; i++) {
      const s = reader.squadId(i) & (MAX_SQUADS - 1);
      const x = reader.x(i);
      const z = reader.z(i);
      if (this.stamp[s] !== g) {
        this.stamp[s] = g;
        this.minX[s] = this.maxX[s] = x;
        this.minZ[s] = this.maxZ[s] = z;
        this.owner[s] = reader.owner(i);
        this.unitType[s] = reader.unitType(i);
        this.count[s] = 1;
        this.active[this.present++] = s;
      } else {
        if (x < this.minX[s]!) this.minX[s] = x;
        else if (x > this.maxX[s]!) this.maxX[s] = x;
        if (z < this.minZ[s]!) this.minZ[s] = z;
        else if (z > this.maxZ[s]!) this.maxZ[s] = z;
        this.count[s] = (this.count[s] ?? 0) + 1;
      }
    }
    // Ascending ids make selection results and tie-breaks independent of soldier order.
    this.active.subarray(0, this.present).sort();
    this.version++;
  }

  /** True when the squad was in the last snapshot. */
  has(squad: number): boolean {
    const s = squad & (MAX_SQUADS - 1);
    return this.stamp[s] === this.generation;
  }

  centreX(squad: number): number {
    return ((this.minX[squad] ?? 0) + (this.maxX[squad] ?? 0)) / 2;
  }
  centreZ(squad: number): number {
    return ((this.minZ[squad] ?? 0) + (this.maxZ[squad] ?? 0)) / 2;
  }
}
