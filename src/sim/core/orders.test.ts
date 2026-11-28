import { describe, expect, it } from 'vitest';
import { CellClass, type MapDef } from '../../data/maps';
import {
  CMD_QUEUE,
  CommandType,
  frontageFlags,
  INPUT_DELAY_TICKS,
  Reject,
  Stance,
  type Command,
} from '../commands';
import { Formation } from '../nav/formation';
import { buildNavGrid } from '../nav/grid';
import { createMovement, placeSquad, registerMovement } from '../nav/movement';
import { playReplay, startRecording } from './replay';
import { createSim, simHash, stepSim, submit, type Sim } from './tick';
import { createSquad } from './world';

const Q = 256;

const OPEN: MapDef = {
  id: 'open',
  name: 'Open',
  cells: 96,
  cellM: 2,
  seed: 1,
  noiseM: 0,
  hills: [],
  features: [{ kind: CellClass.Blocked, shape: 'rect', x0: 0, z0: 0, x1: 1, z1: 1 }],
  starts: [],
  wellsprings: [],
};
const MAP_Q = OPEN.cells * OPEN.cellM * Q;

function setup(sim: Sim): number[] {
  const mv = createMovement(buildNavGrid(OPEN), 2000);
  registerMovement(sim, mv);
  const ids: number[] = [];
  for (let i = 0; i < 2; i++) {
    const id = createSquad(sim.world, {
      owner: i,
      unitType: 0,
      count: 60,
      hp: 100,
      x: (40 + i * 20) * Q,
      z: 40 * Q,
      facing: 0,
      formation: Formation.Line,
      stance: Stance.Aggressive,
    });
    placeSquad(sim.world, mv, id);
    ids.push(id);
  }
  return ids;
}

function cmd(sim: Sim, over: Partial<Command> & Pick<Command, 'type' | 'squadIds'>): Command {
  return {
    tick: sim.world.tick + INPUT_DELAY_TICKS,
    playerId: 0,
    x: 0,
    z: 0,
    arg: 0xffff,
    flags: 0,
    ...over,
  };
}

function run(sim: Sim, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepSim(sim);
}

function width(sim: Sim, id: number): number {
  const w = sim.world;
  const q = w.squads;
  const first = q.first[id] as number;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = first; i < first + (q.count[id] as number); i++) {
    const x = w.soldiers.posX[i] as number;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return (hi - lo) / Q;
}

describe('M4-T4 orders in the sim', () => {
  it('stance and formation commands take effect at once and are validated', () => {
    const sim = createSim({ seed: 1, mapX: MAP_Q, mapZ: MAP_Q });
    const [a, b] = setup(sim) as [number, number];
    expect(
      submit(sim, cmd(sim, { type: CommandType.Stance, squadIds: [a], arg: Stance.Hold })),
    ).toBe(Reject.None);
    submit(sim, cmd(sim, { type: CommandType.Formation, squadIds: [a], arg: Formation.Wedge }));
    run(sim, INPUT_DELAY_TICKS + 1);
    expect(sim.world.squads.stance[a]).toBe(Stance.Hold);
    expect(sim.world.squads.formation[a]).toBe(Formation.Wedge);
    // Unchanged for the squad that was not named, and nothing was queued as an order.
    expect(sim.world.squads.stance[b]).toBe(Stance.Aggressive);
    expect(sim.world.squads.orderLen[a]).toBe(0);
    // An id outside the table is refused when it executes.
    submit(sim, cmd(sim, { type: CommandType.Stance, squadIds: [a], arg: 99 }));
    run(sim, INPUT_DELAY_TICKS + 1);
    expect(sim.world.squads.stance[a]).toBe(Stance.Hold);
    expect(sim.queue.rejected[Reject.BadType]).toBeGreaterThan(0);
  });

  it('a squad cannot be ordered by another player', () => {
    const sim = createSim({ seed: 1, mapX: MAP_Q, mapZ: MAP_Q });
    const [a] = setup(sim) as [number];
    submit(
      sim,
      cmd(sim, { type: CommandType.Stance, squadIds: [a], playerId: 1, arg: Stance.Hold }),
    );
    run(sim, INPUT_DELAY_TICKS + 1);
    expect(sim.world.squads.stance[a]).toBe(Stance.Aggressive);
    expect(sim.queue.rejected[Reject.NotOwner]).toBe(1);
  });

  it('attack-move and retreat walk to the target like a move', () => {
    const sim = createSim({ seed: 1, mapX: MAP_Q, mapZ: MAP_Q });
    const [a, b] = setup(sim) as [number, number];
    submit(sim, cmd(sim, { type: CommandType.AttackMove, squadIds: [a], x: 40 * Q, z: 20 * Q }));
    submit(
      sim,
      cmd(sim, { type: CommandType.Retreat, squadIds: [b], playerId: 1, x: 60 * Q, z: 70 * Q }),
    );
    run(sim, 400);
    const q = sim.world.squads;
    expect(Math.abs((q.centreZ[a] as number) - 20 * Q)).toBeLessThan(2 * Q);
    expect(Math.abs((q.centreZ[b] as number) - 70 * Q)).toBeLessThan(2 * Q);
    expect(q.orderLen[a]).toBe(0);
    expect(q.orderLen[b]).toBe(0);
  });

  it('hold stops a moving squad where it stands', () => {
    const sim = createSim({ seed: 1, mapX: MAP_Q, mapZ: MAP_Q });
    const [a] = setup(sim) as [number];
    submit(sim, cmd(sim, { type: CommandType.Move, squadIds: [a], x: 40 * Q, z: 85 * Q }));
    run(sim, 30);
    submit(sim, cmd(sim, { type: CommandType.Hold, squadIds: [a] }));
    run(sim, INPUT_DELAY_TICKS + 2);
    const z = sim.world.squads.centreZ[a] as number;
    expect(z).toBeGreaterThan(40 * Q);
    expect(z).toBeLessThan(80 * Q);
    run(sim, 60);
    expect(sim.world.squads.centreZ[a]).toBe(z);
  });

  it('queued orders run in order', () => {
    const sim = createSim({ seed: 1, mapX: MAP_Q, mapZ: MAP_Q });
    const [a] = setup(sim) as [number];
    submit(sim, cmd(sim, { type: CommandType.Move, squadIds: [a], x: 40 * Q, z: 20 * Q }));
    submit(
      sim,
      cmd(sim, { type: CommandType.Move, squadIds: [a], x: 80 * Q, z: 20 * Q, flags: CMD_QUEUE }),
    );
    run(sim, INPUT_DELAY_TICKS + 1);
    expect(sim.world.squads.orderLen[a]).toBe(2);
    run(sim, 600);
    const q = sim.world.squads;
    expect(Math.abs((q.centreX[a] as number) - 80 * Q)).toBeLessThan(2 * Q);
    expect(q.orderLen[a]).toBe(0);
  });

  it('face-drag moves to the middle of the line, faces it and holds the dragged frontage', () => {
    const sim = createSim({ seed: 1, mapX: MAP_Q, mapZ: MAP_Q });
    const [a] = setup(sim) as [number];
    const natural = width(sim, a);
    // Face east (a quarter turn is 0x4000 brads) with a 20 m line.
    submit(
      sim,
      cmd(sim, {
        type: CommandType.Face,
        squadIds: [a],
        x: 40 * Q,
        z: 60 * Q,
        arg: 0x4000,
        flags: frontageFlags(20),
      }),
    );
    run(sim, 500);
    const q = sim.world.squads;
    expect(q.facing[a]).toBe(0x4000);
    expect(Math.abs((q.centreZ[a] as number) - 60 * Q)).toBeLessThan(2 * Q);
    // Facing east, the line runs north to south, so its x extent is small and it is narrower
    // than the natural single line the squad started in.
    expect(natural).toBeGreaterThan(20);
    const w = sim.world;
    const first = q.first[a] as number;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = first; i < first + (q.count[a] as number); i++) {
      const z = w.soldiers.posZ[i] as number;
      if (z < lo) lo = z;
      if (z > hi) hi = z;
    }
    expect((hi - lo) / Q).toBeLessThan(24);
    expect((hi - lo) / Q).toBeGreaterThan(8);
  });

  it('every order type round-trips through a replay with matching hashes', () => {
    const live = createSim({ seed: 7, mapX: MAP_Q, mapZ: MAP_Q });
    const recorder = startRecording(live, { map: 'open', seed: 7, players: 2 });
    const [a, b] = setup(live) as [number, number];
    const script: [number, Command][] = [
      [0, cmd(live, { type: CommandType.Move, squadIds: [a], x: 30 * Q, z: 60 * Q })],
      [
        2,
        cmd(live, {
          type: CommandType.AttackMove,
          squadIds: [b],
          playerId: 1,
          x: 70 * Q,
          z: 60 * Q,
        }),
      ],
      [5, cmd(live, { type: CommandType.Stance, squadIds: [a], arg: Stance.Skirmish })],
      [6, cmd(live, { type: CommandType.Formation, squadIds: [a], arg: Formation.Column })],
      [
        40,
        cmd(live, { type: CommandType.Retreat, squadIds: [b], playerId: 1, x: 70 * Q, z: 20 * Q }),
      ],
      [
        60,
        cmd(live, {
          type: CommandType.Face,
          squadIds: [a],
          x: 40 * Q,
          z: 70 * Q,
          arg: 0x8000,
          flags: frontageFlags(16) | CMD_QUEUE,
        }),
      ],
      [90, cmd(live, { type: CommandType.Hold, squadIds: [a] })],
    ];
    let next = 0;
    for (let t = 0; t < 300; t++) {
      while (next < script.length && (script[next] as [number, Command])[0] <= t) {
        const [, c] = script[next] as [number, Command];
        expect(submit(live, { ...c, tick: live.world.tick + INPUT_DELAY_TICKS })).toBe(Reject.None);
        next++;
      }
      stepSim(live);
      recorder.afterStep(live);
    }
    const types = new Set(recorder.replay.commands.map((c) => c.type));
    expect(types.size).toBe(7 - 0);
    const result = playReplay(recorder.replay, (sim) => {
      setup(sim);
    });
    expect(result.divergedAt).toBe(-1);
    expect(result.hash).toBe(simHash(live));
  });
});
