import { describe, expect, it } from 'vitest';
import { CMD_QUEUE, CommandType, INPUT_DELAY_TICKS, Reject, type Command } from '../commands';
import { COMMAND_CAPACITY } from './commandQueue';
import { rngBelow } from './rng';
import {
  CHECKPOINT_TICKS,
  Phase,
  createSim,
  enableProfiler,
  killSoldier,
  playReplay,
  registerSystem,
  resetProfilerMax,
  simHash,
  startRecording,
  stepSim,
  submit,
  type Sim,
} from './index';
import { addSoldiers, checkWorld, createSquad, ORDER_RING, type SquadSpec } from './world';

const MAP = 256 * 1000;

function squad(sim: Sim, owner: number, count = 10): number {
  const spec: SquadSpec = {
    count,
    owner,
    unitType: 0,
    hp: 100,
    x: 100 * 256,
    z: 100 * 256,
    facing: 0,
    formation: 0,
    stance: 0,
  };
  return createSquad(sim.world, spec);
}

function cmd(over: Partial<Command> & Pick<Command, 'squadIds'>): Command {
  return {
    tick: INPUT_DELAY_TICKS,
    playerId: 0,
    type: CommandType.Move,
    x: 500 * 256,
    z: 500 * 256,
    arg: 0xffff,
    flags: 0,
    ...over,
  };
}

function newSim(seed = 1): Sim {
  return createSim({ seed, mapX: MAP, mapZ: MAP });
}

describe('system registry', () => {
  it('runs systems by phase, then registration order, after commands', () => {
    const sim = newSim();
    const log: string[] = [];
    registerSystem(sim, 'damage', Phase.Damage, () => log.push('damage'));
    registerSystem(sim, 'ai', Phase.Ai, () => log.push('ai'));
    registerSystem(sim, 'move-b', Phase.Movement, () => log.push('move-b'));
    registerSystem(sim, 'move-a', Phase.Movement, () => log.push('move-a'));
    registerSystem(sim, 'orders', Phase.Orders, (w) => log.push(`orders:${w.squads.orderLen[0]}`));
    const id = squad(sim, 0);
    submit(sim, cmd({ squadIds: [id], tick: 0 }));
    stepSim(sim);
    expect(log).toEqual(['ai', 'orders:1', 'move-b', 'move-a', 'damage']);
    expect(sim.world.tick).toBe(1);
  });
});

describe('profiler', () => {
  it('times commands, each system in order and compaction with the injected clock', () => {
    const sim = newSim();
    let clock = 0;
    const p = enableProfiler(sim, () => clock);
    registerSystem(sim, 'late', Phase.Damage, () => void (clock += 5));
    registerSystem(sim, 'early', Phase.Movement, () => void (clock += 2));
    expect(p.names).toEqual(['commands', 'early', 'late', 'compact']);
    stepSim(sim);
    expect(p.last).toEqual([0, 2, 5, 0]);
    expect(p.tickLast).toBe(7);
    stepSim(sim);
    expect(p.mean[2]).toBeCloseTo(0.5 * 0.9 + 0.5, 9); // alpha 0.1, starting from 0
    expect(p.tickMax).toBe(7);
    resetProfilerMax(p);
    expect(p.max.every((v) => v === 0)).toBe(true);
  });
});

describe('command queue', () => {
  it('rejects commands for squads of another player and applies the rest', () => {
    const sim = newSim();
    const mine = squad(sim, 0);
    const theirs = squad(sim, 1);
    submit(sim, cmd({ squadIds: [mine, theirs], tick: 0 }));
    stepSim(sim);
    expect(sim.world.squads.orderLen[mine]).toBe(1);
    expect(sim.world.squads.orderLen[theirs]).toBe(0);
    expect(sim.queue.rejected[Reject.NotOwner]).toBe(1);
  });

  it('still orders a squad that lost every soldier but was not destroyed', () => {
    const sim = newSim();
    const id = squad(sim, 0, 1);
    expect(submit(sim, cmd({ squadIds: [id], tick: 1 }))).toBe(Reject.None);
    killSoldier(sim.world, 0);
    stepSim(sim);
    stepSim(sim);
    expect(sim.world.squads.orderLen[id]).toBe(1); // still owned, order accepted
    expect(checkWorld(sim.world)).toBeNull();
  });

  it('refuses malformed, late and out-of-map commands', () => {
    const sim = newSim();
    const id = squad(sim, 0);
    expect(submit(sim, cmd({ squadIds: [id], x: 2 ** 32 + 256 }))).toBe(Reject.OutOfMap);
    expect(submit(sim, cmd({ squadIds: [id], playerId: 9 }))).toBe(Reject.BadPlayer);
    expect(submit(sim, cmd({ squadIds: [id], type: 99 }))).toBe(Reject.BadType);
    expect(submit(sim, cmd({ squadIds: [] }))).toBe(Reject.BadSquads);
    expect(submit(sim, cmd({ squadIds: [5000] }))).toBe(Reject.BadSquads);
    stepSim(sim);
    stepSim(sim);
    expect(submit(sim, cmd({ squadIds: [id], tick: 1 }))).toBe(Reject.Late);
    submit(sim, cmd({ squadIds: [id], tick: 2, x: MAP + 1 }));
    stepSim(sim);
    expect(sim.world.squads.orderLen[id]).toBe(0);
    expect(sim.queue.rejected[Reject.OutOfMap]).toBe(2);
  });

  it('replaces orders by default and appends with the queue flag, in arrival order', () => {
    const sim = newSim();
    const id = squad(sim, 0);
    const a = cmd({ squadIds: [id], tick: 0, x: 1 * 256 });
    const b = cmd({ squadIds: [id], tick: 0, x: 2 * 256, flags: CMD_QUEUE });
    const c = cmd({ squadIds: [id], tick: 0, x: 3 * 256, flags: CMD_QUEUE });
    submit(sim, a);
    submit(sim, b);
    submit(sim, c);
    stepSim(sim);
    const q = sim.world.squads;
    expect(q.orderLen[id]).toBe(3);
    expect([0, 1, 2].map((k) => q.orderX[id * ORDER_RING + k])).toEqual([256, 512, 768]);
    submit(sim, cmd({ squadIds: [id], tick: 1, x: 9 * 256 }));
    stepSim(sim);
    expect(q.orderLen[id]).toBe(1);
    expect(q.orderX[id * ORDER_RING]).toBe(9 * 256);
  });

  it('applies players in id order whatever the arrival order', () => {
    const run = (firstPlayer: number): number => {
      const sim = newSim();
      const a = squad(sim, 0);
      const b = squad(sim, 1);
      const order = firstPlayer === 0 ? [0, 1] : [1, 0];
      for (const p of order)
        submit(sim, cmd({ squadIds: [p === 0 ? a : b], playerId: p, tick: 0 }));
      let log = '';
      registerSystem(sim, 'spy', Phase.Orders, () => {
        log = `${sim.queue.applied}`;
      });
      stepSim(sim);
      expect(log).toBe('2');
      return simHash(sim);
    };
    expect(run(0)).toBe(run(1));
  });

  it('holds COMMAND_CAPACITY commands and then reports Full', () => {
    const sim = newSim();
    const id = squad(sim, 0);
    for (let i = 0; i < COMMAND_CAPACITY; i++) {
      expect(submit(sim, cmd({ squadIds: [id], tick: 5 }))).toBe(Reject.None);
    }
    expect(submit(sim, cmd({ squadIds: [id], tick: 5 }))).toBe(Reject.Full);
  });
});

/** A small deterministic battle: a mover system, random casualties and scripted orders. */
function setupBattle(sim: Sim): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(squad(sim, i % 2, 40 + i * 5));
  registerSystem(sim, 'drift', Phase.Movement, (w) => {
    for (let i = 0; i < w.soldierCount; i++) {
      w.soldiers.posX[i] = (w.soldiers.posX[i] as number) + 64 + rngBelow(w.rng, 64);
      w.soldiers.posZ[i] = (w.soldiers.posZ[i] as number) + rngBelow(w.rng, 32);
    }
  });
  registerSystem(sim, 'casualties', Phase.Damage, (w, tick) => {
    if (tick % 7 === 0 && w.soldierCount > 0) killSoldier(w, rngBelow(w.rng, w.soldierCount));
    if (tick % 31 === 0) addSoldiers(w, 0, 2, 100, 0, 0);
  });
  return ids;
}

describe('replay', () => {
  it('re-simulates a scripted command log to the same hash and checkpoints', () => {
    const sim = newSim(777);
    const ids = setupBattle(sim);
    const rec = startRecording(sim, { map: 'test', seed: 777, players: 2 });
    for (let t = 0; t < 600; t++) {
      if (t % 25 === 0) {
        const squadId = ids[(t / 25) % ids.length] as number;
        submit(
          sim,
          cmd({
            squadIds: [squadId],
            playerId: squadId % 2,
            tick: sim.world.tick + INPUT_DELAY_TICKS,
            x: (t % 900) * 256,
            z: ((t * 7) % 900) * 256,
          }),
        );
      }
      stepSim(sim);
      rec.afterStep(sim);
    }
    expect(rec.replay.commands.length).toBeGreaterThan(20);
    expect(rec.replay.checkpoints.length).toBe(600 / CHECKPOINT_TICKS);
    const json = JSON.parse(JSON.stringify(rec.replay)) as typeof rec.replay;
    const res = playReplay(json, (s) => void setupBattle(s));
    expect(res.divergedAt).toBe(-1);
    expect(res.hash).toBe(simHash(sim));
    expect(checkWorld(res.sim.world)).toBeNull();
  });

  it('detects a tampered command log at the first affected checkpoint', () => {
    const sim = newSim(5);
    const ids = setupBattle(sim);
    const rec = startRecording(sim, { map: 'test', seed: 5, players: 2 });
    for (let t = 0; t < 300; t++) {
      if (t === 100) {
        submit(sim, cmd({ squadIds: [ids[0] as number], tick: 102, playerId: 0 }));
      }
      stepSim(sim);
      rec.afterStep(sim);
    }
    const replay = JSON.parse(JSON.stringify(rec.replay)) as typeof rec.replay;
    (replay.commands[0] as { x: number }).x = 1;
    const res = playReplay(replay, (s) => void setupBattle(s));
    expect(res.divergedAt).toBe(150);
  });

  it('replays a burst larger than the queue exactly as it was recorded', () => {
    const sim = newSim(11);
    const id = squad(sim, 0);
    const rec = startRecording(sim, { map: 'test', seed: 11, players: 1 });
    // 600 commands in one tick: 512 fit, the rest are refused, in the match and in the replay.
    for (let i = 0; i < 600; i++) {
      submit(sim, cmd({ squadIds: [id], tick: 2, x: (i + 1) * 256, flags: CMD_QUEUE }));
    }
    for (let t = 0; t < 100; t++) {
      stepSim(sim);
      rec.afterStep(sim);
    }
    expect(rec.replay.commands.length).toBe(512);
    const res = playReplay(JSON.parse(JSON.stringify(rec.replay)), (s) => void squad(s, 0));
    expect(res.divergedAt).toBe(-1);
    expect(res.hash).toBe(simHash(sim));
  });

  it('rejects an unknown replay version', () => {
    const sim = newSim();
    const rec = startRecording(sim, { map: 'test', seed: 1, players: 1 });
    rec.replay.version = 99;
    expect(() => playReplay(rec.replay, () => undefined)).toThrow(/version/);
  });
});
