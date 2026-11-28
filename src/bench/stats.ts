/** Summary statistics for a run, over preallocated sample buffers. */

export interface Distribution {
  readonly count: number;
  readonly mean: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
}

/** Fixed-capacity sample store: pushing past capacity drops the sample, never allocates. */
export class Samples {
  private readonly values: Float64Array;
  private n = 0;
  dropped = 0;

  constructor(capacity: number) {
    this.values = new Float64Array(capacity);
  }

  push(value: number): void {
    if (this.n >= this.values.length) {
      this.dropped++;
      return;
    }
    this.values[this.n++] = value;
  }

  get count(): number {
    return this.n;
  }

  /** Mean, percentiles (nearest rank) and maximum. Allocates once; call at the end of a run. */
  summarize(): Distribution {
    if (this.n === 0) return { count: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 };
    const sorted = this.values.slice(0, this.n).sort();
    let sum = 0;
    for (let i = 0; i < this.n; i++) sum += sorted[i]!;
    const at = (p: number) => sorted[Math.min(this.n - 1, Math.ceil((p / 100) * this.n) - 1)]!;
    return {
      count: this.n,
      mean: sum / this.n,
      p50: at(50),
      p95: at(95),
      p99: at(99),
      max: sorted[this.n - 1]!,
    };
  }
}

/** Running mean and maximum of a value sampled every frame. */
export class Running {
  private sum = 0;
  private n = 0;
  max = 0;

  push(value: number): void {
    this.sum += value;
    this.n++;
    if (value > this.max) this.max = value;
  }

  get mean(): number {
    return this.n === 0 ? 0 : this.sum / this.n;
  }

  get count(): number {
    return this.n;
  }
}
