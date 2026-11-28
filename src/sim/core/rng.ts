/**
 * Seeded 32-bit generator for the sim (docs/03 section 4.1): sfc32 (Small Fast Counter), four
 * 32-bit words of state held in a `Uint32Array` so it lives in sim state, is hashed with it
 * and is restored from a snapshot by copying four words. Nothing here allocates after
 * {@link createRng}.
 */

export type RngState = Uint32Array;

export const RNG_WORDS = 4;

/** One SplitMix32 step: advances `x` by the golden-ratio increment and mixes it. */
function mix(x: number): number {
  let z = x;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

/**
 * Seeds `state` in place from a 32-bit integer seed (SplitMix32 expansion, no allocation).
 * The same seed always gives the same stream.
 */
export function rngSeed(state: RngState, seed: number): void {
  let x = seed | 0;
  x = (x + 0x9e3779b9) | 0;
  state[0] = mix(x);
  x = (x + 0x9e3779b9) | 0;
  state[1] = mix(x);
  x = (x + 0x9e3779b9) | 0;
  state[2] = mix(x);
  state[3] = 1; // the counter word
  // Discard the first outputs so low-entropy seeds decorrelate.
  for (let i = 0; i < 12; i++) rngNext(state);
}

/** A new generator seeded with `seed`. */
export function createRng(seed: number): RngState {
  const state = new Uint32Array(RNG_WORDS);
  rngSeed(state, seed);
  return state;
}

/** Next unsigned 32-bit value, 0 to 4,294,967,295. */
export function rngNext(state: RngState): number {
  const a = state[0] as number;
  const b = state[1] as number;
  const c = state[2] as number;
  const d = state[3] as number;
  const t = (((a + b) | 0) + d) | 0;
  state[3] = (d + 1) | 0;
  state[0] = b ^ (b >>> 9);
  state[1] = (c + (c << 3)) | 0;
  state[2] = ((c << 21) | (c >>> 11)) + t;
  return t >>> 0;
}

/** Uniform integer in [0, n) for 0 < n <= 2^32 (multiply-shift; bias is under n / 2^32). */
export function rngBelow(state: RngState, n: number): number {
  return Math.floor((rngNext(state) * n) / 4_294_967_296);
}

/** Uniform integer in [lo, hi] inclusive. */
export function rngRange(state: RngState, lo: number, hi: number): number {
  return lo + rngBelow(state, hi - lo + 1);
}

/** True with probability `num / den` (integers, 0 <= num <= den, den > 0). */
export function rngChance(state: RngState, num: number, den: number): boolean {
  return rngBelow(state, den) < num;
}

/** Copies the four state words from `from` to `to`. */
export function rngCopy(to: RngState, from: RngState): void {
  to.set(from);
}
