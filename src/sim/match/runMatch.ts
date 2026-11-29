import { MAPS } from '../../data/maps';
import type { Difficulty } from '../ai';
import { createSim, simHash, stepSim } from '../core';
import { MatchResult } from '../economy';
import { createSquad, destroySquad } from '../core/world';
import { buildNavGrid } from '../nav/grid';
import { createMovement, registerMovement } from '../nav/movement';
import { setupSandbox } from '../scenarios/sandbox';
import { MAX_SOLDIERS } from '../snapshot';

/**
 * A headless match (M8-T3): the sandbox rules with the AI in both seats, stepped as fast as the
 * machine allows with no snapshots, no rendering and no main thread. Used by `npm run match` and
 * as a long smoke test. It runs the same sim a player does, so what it reports is what the game
 * would do.
 */

export interface MatchOptions {
  readonly seed: number;
  readonly p1: Difficulty;
  readonly p2: Difficulty;
  /** Stop after this many ticks (10 per second of game time) if nobody has won. */
  readonly maxTicks: number;
  readonly soldiers?: number;
  readonly mapId?: string;
  /**
   * Squad ids are shifted up by this many before the seats are set up (squads are made and
   * destroyed first; it is ids that shift, not owners). Matches do not use the seed, so this is the perturbation fairness checks
   * use: it changes which ids each seat gets without changing the rules.
   */
  readonly idShift?: number;
}

export interface MatchReport {
  /** 0 or 1 for the winning seat, 2 for a draw, -1 when `maxTicks` ran out first. */
  readonly winner: number;
  readonly ticks: number;
  /** State hash at the end, for determinism checks. */
  readonly hash: number;
  /** Army value (Flux of the soldiers alive) of each seat, every `sampleEvery` ticks. */
  readonly curve: readonly { tick: number; value: readonly [number, number] }[];
  readonly sampleEvery: number;
}

const SAMPLE_EVERY = 100;

export function runMatch(options: MatchOptions): MatchReport {
  const map = MAPS.find((m) => m.id === options.mapId) ?? (MAPS[0] as (typeof MAPS)[number]);
  const size = map.cells * map.cellM;
  const sim = createSim({ seed: options.seed, mapX: size * 256, mapZ: size * 256 });
  const mv = createMovement(buildNavGrid(map), MAX_SOLDIERS);
  registerMovement(sim, mv);
  const shift = options.idShift ?? 0;
  for (let k = 0; k < shift; k++) {
    const id = createSquad(sim.world, {
      owner: 0,
      unitType: 0,
      count: 1,
      hp: 1,
      x: 0,
      z: 0,
      facing: 0,
      formation: 0,
      stance: 0,
    });
    if (id >= 0) destroySquad(sim.world, id);
  }
  const info = setupSandbox(sim, mv, map, options.soldiers ?? 2000, [
    { seat: 0, difficulty: options.p1 },
    { seat: 1, difficulty: options.p2 },
  ]);
  const { econ } = info;
  const w = sim.world;
  const curve: { tick: number; value: readonly [number, number] }[] = [];

  const armyValue = (): [number, number] => {
    const v: [number, number] = [0, 0];
    const q = w.squads;
    for (let k = 0; k < w.squadOrderLen; k++) {
      const id = w.squadOrder[k] as number;
      const owner = q.owner[id] as number;
      if (owner > 1) continue;
      const type = q.unitType[id] as number;
      const full = (econ.unitSquad[type] as number) || 1;
      v[owner === 0 ? 0 : 1] += Math.trunc(
        ((econ.unitCost[type] as number) * (q.count[id] as number)) / full,
      );
    }
    return v;
  };

  let winner = -1;
  while (w.tick < options.maxTicks) {
    stepSim(sim);
    if (w.tick % SAMPLE_EVERY === 0) curve.push({ tick: w.tick, value: armyValue() });
    if (econ.winner !== MatchResult.Undecided) {
      winner = econ.winner === MatchResult.Draw ? 2 : econ.winner;
      break;
    }
  }
  return {
    winner,
    ticks: w.tick,
    hash: simHash(sim),
    curve,
    sampleEvery: SAMPLE_EVERY,
  };
}
