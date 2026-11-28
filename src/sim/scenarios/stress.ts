import { CommandType, INPUT_DELAY_TICKS } from '../commands';
import { rngBelow } from '../core/rng';
import { Phase, registerSystem, submit, type Sim } from '../core/tick';
import { addSoldiers, killSoldier } from '../core/world';
import type { Movement } from '../nav/movement';
import { MARCH_SQUAD_SIZE, setupMarch, type MarchInfo } from './march';

/**
 * Stress scenario for the determinism, allocation and benchmark gates (M2-T5): the march
 * scenario plus casualties, reinforcements and a steady stream of player commands, so the
 * tick exercises swap-removal, compaction, the uid ring, the command queue and the RNG.
 * Not game rules; combat replaces the churn in M5.
 */

/** Soldiers killed per tick per 10,000 in the army. */
const KILLS_PER_10K = 8;

export function setupStress(sim: Sim, mv: Movement, soldiers: number, mapSizeM: number): MarchInfo {
  const info = setupMarch(sim, mv, soldiers, mapSizeM);
  const perTick = Math.max(1, Math.floor((info.soldiers * KILLS_PER_10K) / 10_000));
  registerSystem(sim, 'churn', Phase.Damage, (w, tick) => {
    for (let k = 0; k < perTick && w.soldierCount > 0; k++) {
      killSoldier(w, rngBelow(w.rng, w.soldierCount));
    }
    // Every squad is topped back up to full strength every 20 ticks, one squad per tick.
    if (w.squadOrderLen > 0) {
      const id = w.squadOrder[tick % w.squadOrderLen] as number;
      if (tick % 20 === 0 || w.squads.count[id] === 0) {
        const missing = MARCH_SQUAD_SIZE - (w.squads.count[id] as number);
        if (missing > 0)
          addSoldiers(
            w,
            id,
            missing,
            100,
            w.squads.centreX[id] as number,
            w.squads.centreZ[id] as number,
          );
      }
    }
  });
  return info;
}

/**
 * Submits this tick's scripted commands: every 5th tick one squad gets a Move to a point
 * drawn from the sim's own RNG stream, issued for the owner that really owns it. Call once
 * per tick before {@link stepSim}.
 */
export function stressCommands(sim: Sim): void {
  const w = sim.world;
  if (w.tick % 5 !== 0 || w.squadOrderLen === 0) return;
  const id = w.squadOrder[(w.tick / 5) % w.squadOrderLen] as number;
  submit(sim, {
    tick: w.tick + INPUT_DELAY_TICKS,
    playerId: w.squads.owner[id] as number,
    type: CommandType.Move,
    squadIds: [id],
    x: (40 + ((w.tick * 7919) % 300)) * 256,
    z: (40 + ((w.tick * 104729) % 300)) * 256,
    arg: 0xffff,
    flags: 0,
  });
}
