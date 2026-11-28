/**
 * Per-squad culling data (architecture doc section 5: "Culling. Per squad on the CPU against
 * a padded camera rectangle"). Bounds are rebuilt from each snapshot; tables are allocated
 * once at the squad capacity of doc 4.2.
 */

export const MAX_SQUADS = 1024;

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function createRect(): Rect {
  return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
}

/** True when `inner` lies entirely inside `outer`. */
export function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.minX >= outer.minX &&
    inner.maxX <= outer.maxX &&
    inner.minZ >= outer.minZ &&
    inner.maxZ <= outer.maxZ
  );
}

/** Writes `rect` grown by `padX` and `padZ` on every side into `out`. */
export function expandRect(rect: Rect, padX: number, padZ: number, out: Rect): void {
  out.minX = rect.minX - padX;
  out.maxX = rect.maxX + padX;
  out.minZ = rect.minZ - padZ;
  out.maxZ = rect.maxZ + padZ;
}

/** Bounding box, owner and strength of every squad seen in the last snapshot. */
export class SquadBounds {
  readonly minX = new Float32Array(MAX_SQUADS);
  readonly maxX = new Float32Array(MAX_SQUADS);
  readonly minZ = new Float32Array(MAX_SQUADS);
  readonly maxZ = new Float32Array(MAX_SQUADS);
  readonly owner = new Uint8Array(MAX_SQUADS);
  readonly count = new Uint16Array(MAX_SQUADS);
  /** Squad ids present in the last snapshot, in first-seen order; `present` entries are valid. */
  readonly active = new Uint16Array(MAX_SQUADS);
  present = 0;

  private readonly stamp = new Uint32Array(MAX_SQUADS);
  private generation = 1;

  /** Starts a new snapshot: forgets every squad without clearing the tables. */
  reset(): void {
    this.generation = (this.generation + 1) >>> 0 || 1;
    this.present = 0;
  }

  add(squad: number, x: number, z: number, owner: number): void {
    const s = squad & (MAX_SQUADS - 1);
    if (this.stamp[s] !== this.generation) {
      this.stamp[s] = this.generation;
      this.minX[s] = this.maxX[s] = x;
      this.minZ[s] = this.maxZ[s] = z;
      this.owner[s] = owner;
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

  /** True when the squad's bounds overlap `rect`. Unknown squads are not visible. */
  visible(squad: number, rect: Rect): boolean {
    const s = squad & (MAX_SQUADS - 1);
    if (this.stamp[s] !== this.generation) return false;
    return (
      this.maxX[s]! >= rect.minX &&
      this.minX[s]! <= rect.maxX &&
      this.maxZ[s]! >= rect.minZ &&
      this.minZ[s]! <= rect.maxZ
    );
  }
}
