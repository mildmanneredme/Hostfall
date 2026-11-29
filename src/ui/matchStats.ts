/** Statistics shown on the result screen, from the last snapshot's readout. Pure, so it can be tested. */

export interface MatchSummary {
  /** The seat the figures are read from; the title must use the same one. */
  readonly seat: number;
  /** "12:34" game time. */
  readonly time: string;
  /** [you, the enemy]: Command Points in use, which is the size of the army. */
  readonly army: readonly [number, number];
  /** [you, the enemy]: Flux in hand. */
  readonly flux: readonly [number, number];
}

/** Game time as minutes and seconds from the tick count (10 ticks a second). */
export function formatDuration(ticks: number): string {
  const total = Math.max(0, Math.floor(ticks / 10));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/** The opposing seat in a two-seat match. */
const foe = (seat: number): number => (seat === 0 ? 1 : 0);

export function matchSummary(
  tick: number,
  eco: {
    readonly flux: readonly number[];
    readonly cpUsed: readonly number[];
  },
  seat = 0,
): MatchSummary {
  const e = foe(seat);
  return {
    seat,
    time: formatDuration(tick),
    army: [eco.cpUsed[seat] ?? 0, eco.cpUsed[e] ?? 0],
    flux: [eco.flux[seat] ?? 0, eco.flux[e] ?? 0],
  };
}

/** Headline for the winner, seen from the local player's seat. */
export function resultTitle(winner: number, seat = 0): string {
  return winner === seat ? 'Victory' : winner === foe(seat) ? 'Defeat' : 'Draw';
}

/**
 * The summary to show: the one already taken, or, on the first snapshot with a winner, a new one.
 * The sim keeps running after the match is decided, so the live values must not replace it.
 */
export function latchSummary(
  current: MatchSummary | null,
  winner: number,
  tick: number,
  eco: { readonly flux: readonly number[]; readonly cpUsed: readonly number[] },
  seat = 0,
): MatchSummary | null {
  if (current !== null) return current;
  return winner >= 0 ? matchSummary(tick, eco, seat) : null;
}
