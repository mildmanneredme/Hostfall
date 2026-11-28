import { ATAN_OCTANT, SIN_QUARTER } from './tables';

/**
 * Fixed-point and integer math for the deterministic sim (docs/03 section 4.1).
 *
 * Positions are Int32 in 1/256 m ({@link FP_SHIFT} fraction bits). Angles are "brads":
 * 65,536 per turn, 0 faces -z (north) and they grow clockwise seen from above, the same
 * convention the snapshot uses. Trig values are Q16: 65,536 means 1.0.
 *
 * Every function takes and returns integer-valued numbers and keeps intermediates below
 * 2^53, which is why products of two Int32 values go through {@link mulShift} only when
 * the caller knows the product fits.
 */

/** Fraction bits of a position or length. */
export const FP_SHIFT = 8;
/** 1 m in fixed point. */
export const FP_ONE = 1 << FP_SHIFT;
/** Brads in a full turn. */
export const TURN = 65_536;
/** Quarter turn, half turn, in brads. */
export const QUARTER = 16_384;
export const HALF = 32_768;
/** Trig values are Q16. */
export const TRIG_ONE = 65_536;

const MAX_EXACT = Number.MAX_SAFE_INTEGER;
/** 2^26: the largest component whose square is still exact alongside another. */
const SQUARE_LIMIT = 67_108_864;

/** Integer square root (floor) for non-negative integers below 2^53. */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let x = Math.trunc(Math.sqrt(n));
  while (x * x > n) x--;
  while ((x + 1) * (x + 1) <= n) x++;
  return x;
}

/**
 * Integer division truncating toward zero, exact for |a| below 2^53 (a bare `a / b` can
 * round across an integer for large operands). Division by zero returns 0 so a sim bug
 * cannot poison state with Infinity or NaN.
 */
export function idiv(a: number, b: number): number {
  if (b === 0 || a === 0) return 0;
  const s = a > 0 === b > 0 ? 1 : -1; // sign of the quotient
  const ab = Math.abs(b);
  let q = Math.trunc(a / b);
  let r = a - q * b;
  // |q| too large: the remainder flips sign. |q| too small: the remainder reaches |b|.
  while (r !== 0 && r > 0 !== a > 0) {
    q -= s;
    r = a - q * b;
  }
  while (Math.abs(r) >= ab) {
    q += s;
    r = a - q * b;
  }
  return q;
}

/**
 * `a * b / 2^shift` for shift 0 to 30, truncated toward zero. The caller guarantees |a * b| < 2^53 (for
 * example a Q8 length times a Q16 trig value: 2^31 * 2^17 would not fit, but real lengths
 * stay under 2^20).
 */
export function mulShift(a: number, b: number, shift: number): number {
  return Math.trunc((a * b) / (1 << shift));
}

/** As {@link mulShift} but throws when the product would not be exact. For tests and asserts. */
export function mulShiftChecked(a: number, b: number, shift: number): number {
  const p = a * b;
  if (Math.abs(p) > MAX_EXACT) throw new RangeError('mulShift product exceeds 2^53');
  return Math.trunc(p / (1 << shift));
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Length of (dx, dz), floor of the true value when both components are below 2^26. */
export function hypot(dx: number, dz: number): number {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  const m = ax > az ? ax : az;
  if (m < SQUARE_LIMIT) return isqrt(ax * ax + az * az);
  // Larger components would overflow the squares: drop low bits, then restore them.
  let f = 2;
  while (m / f >= SQUARE_LIMIT) f *= 2;
  const x = Math.floor(ax / f);
  const z = Math.floor(az / f);
  return isqrt(x * x + z * z) * f;
}

/**
 * sin of an angle in brads, Q16, within 2 of the real value (linear interpolation of a
 * 256-step quarter-wave table). Any integer angle is accepted (taken modulo a turn).
 */
export function sin(brads: number): number {
  const a = brads & 0xffff;
  // Fold into the first quarter: sin(a) for a in [0, 90] degrees, mirrored and negated.
  const half = a & 0x7fff;
  const q = half <= QUARTER ? half : HALF - half;
  const idx = q >> 6;
  const frac = q & 63;
  const lo = SIN_QUARTER[idx] as number;
  const hi = SIN_QUARTER[idx + 1] as number; // idx + 1 is 257 at the top: the sentinel
  const v = lo + (((hi - lo) * frac + 32) >> 6);
  return a < HALF ? v : 0 - v; // 0 - v keeps zero positive (-0 would break equality and hashing)
}

/** cos of an angle in brads, Q16. */
export function cos(brads: number): number {
  return sin(brads + QUARTER);
}

/** atan(num / den) in brads for 0 <= num <= den, den > 0: 0 to 8,192. */
function atanRatio(num: number, den: number): number {
  const r = idiv(num * TURN, den); // 0..65536 (Q16 ratio)
  const idx = r >> 8;
  const frac = r & 255;
  const lo = ATAN_OCTANT[idx] as number;
  const hi = ATAN_OCTANT[idx + 1] as number;
  return lo + (((hi - lo) * frac + 128) >> 8);
}

/**
 * Angle of the vector (x, y) counter-clockwise from +x, in brads 0 to 65,535 (the maths
 * convention). atan2(0, 0) is 0. Accurate to about one brad.
 */
export function atan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  let a = ay <= ax ? atanRatio(ay, ax) : QUARTER - atanRatio(ax, ay);
  if (x < 0) a = HALF - a;
  if (y < 0) a = TURN - a;
  return a & 0xffff;
}

/**
 * Heading in brads of a displacement on the ground: 0 faces -z (north), 16,384 faces +x
 * (east). (0, 0) gives 0.
 */
export function headingOf(dx: number, dz: number): number {
  return atan2(dx, -dz);
}

/** x component of the unit vector for a heading, Q16: sin(heading). */
export function headingX(heading: number): number {
  return sin(heading);
}

/** z component of the unit vector for a heading, Q16: -cos(heading). */
export function headingZ(heading: number): number {
  return 0 - cos(heading); // not -cos: that gives -0 at 16,384 and 49,152
}

/** Smallest signed difference `to - from` in brads, in [-32768, 32767]. */
export function angleDiff(from: number, to: number): number {
  return ((to - from + HALF) & 0xffff) - HALF;
}
