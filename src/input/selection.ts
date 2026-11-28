import { MAX_SQUADS } from './squadTable';

/**
 * The selected squads. Membership is a flat table so `has` is O(1) from the render loop, and a
 * dense list keeps iteration in selection order. `version` bumps on every change.
 */
export class Selection {
  private readonly member = new Uint8Array(MAX_SQUADS);
  private readonly list = new Uint16Array(MAX_SQUADS);
  private n = 0;
  version = 0;

  get size(): number {
    return this.n;
  }
  has(id: number): boolean {
    return this.member[id & (MAX_SQUADS - 1)] === 1;
  }
  /** The i-th selected squad id, in the order they were added. */
  at(i: number): number {
    return this.list[i] ?? 0;
  }

  add(id: number): boolean {
    const s = id & (MAX_SQUADS - 1);
    if (this.member[s] === 1) return false;
    this.member[s] = 1;
    this.list[this.n++] = s;
    this.version++;
    return true;
  }

  remove(id: number): boolean {
    const s = id & (MAX_SQUADS - 1);
    if (this.member[s] !== 1) return false;
    this.member[s] = 0;
    let k = 0;
    for (let i = 0; i < this.n; i++) {
      const v = this.list[i]!;
      if (v !== s) this.list[k++] = v;
    }
    this.n = k;
    this.version++;
    return true;
  }

  toggle(id: number): void {
    if (!this.remove(id)) this.add(id);
  }

  clear(): void {
    if (this.n === 0) return;
    for (let i = 0; i < this.n; i++) this.member[this.list[i]!] = 0;
    this.n = 0;
    this.version++;
  }

  /** Replaces the selection with just `id`. */
  only(id: number): void {
    if (this.n === 1 && this.has(id)) return;
    this.clear();
    this.add(id);
  }

  /** Drops every squad for which `keep` is false (squads that died or changed hands). */
  retain(keep: (id: number) => boolean): void {
    let k = 0;
    const before = this.n;
    for (let i = 0; i < this.n; i++) {
      const v = this.list[i]!;
      if (keep(v)) this.list[k++] = v;
      else this.member[v] = 0;
    }
    this.n = k;
    if (k !== before) this.version++;
  }
}
