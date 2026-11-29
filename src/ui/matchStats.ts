/** Statistics shown on the result screen, from the last snapshot's readout. Pure, so it can be tested. */

export interface MatchSummary {
  /** "12:34" game time. */
  readonly time: string;
  /** Per player (0 you, 1 the enemy): Command Points in use, which is the size of the army. */
  readonly army: readonly [number, number];
  /** Per player: Flux in hand. */
  readonly flux: readonly [number, number];
}

/** Game time as minutes and seconds from the tick count (10 ticks a second). */
export function formatDuration(ticks: number): string {
  const total = Math.max(0, Math.floor(ticks / 10));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function matchSummary(
  tick: number,
  eco: {
    readonly flux: readonly number[];
    readonly cpUsed: readonly number[];
  },
): MatchSummary {
  return {
    time: formatDuration(tick),
    army: [eco.cpUsed[0] ?? 0, eco.cpUsed[1] ?? 0],
    flux: [eco.flux[0] ?? 0, eco.flux[1] ?? 0],
  };
}

/** Headline for the winner: seat 0 is the player. */
export function resultTitle(winner: number): string {
  return winner === 0 ? 'Victory' : winner === 1 ? 'Defeat' : 'Draw';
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
): MatchSummary | null {
  if (current !== null) return current;
  return winner >= 0 ? matchSummary(tick, eco) : null;
}
