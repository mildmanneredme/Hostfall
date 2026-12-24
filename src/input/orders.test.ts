import { describe, expect, it } from 'vitest';
import { CMD_QUEUE, CommandType, FRONTAGE_FLAG_SHIFT, MAX_COMMAND_SQUADS } from '../sim/commands';
import {
  bradsOf,
  createOrderControl,
  createOrderTracker,
  holdSelected,
  MAX_PATH_WAYPOINTS,
  OrderKind,
  Selection,
  type SquadTable,
  type HitKind,
  type OrderCommand,
} from './index';

function setup(hit: HitKind = 'none') {
  const sent: OrderCommand[] = [];
  const selection = new Selection();
  const tracker = createOrderTracker();
  const ctx = {
    selection,
    tracker,
    // One screen pixel is one metre, screen y is ground z.
    toWorld: (p: { x: number; y: number }, out: { x: number; z: number }) => {
      out.x = p.x;
      out.z = p.y;
    },
    hit: () => hit,
    localPlayer: () => 0,
    mapSize: () => 1000,
    send: (c: OrderCommand) => void sent.push(c),
  };
  return { sent, selection, tracker, ctx, control: createOrderControl(ctx) };
}

describe('ability intent', () => {
  it('sends the slot for every selected squad', () => {
    const g = setup();
    g.selection.add(3);
    g.selection.add(5);
    g.control.handle({ type: 'ability', id: 1 });
    expect(g.sent).toEqual([
      { playerId: 0, type: CommandType.Ability, squadIds: [3, 5], x: 0, z: 0, arg: 1, flags: 0 },
    ]);
  });

  it('does nothing with an empty selection', () => {
    const g = setup();
    g.control.handle({ type: 'ability', id: 0 });
    expect(g.sent).toEqual([]);
  });
});

describe('production intents', () => {
  it('train, cancel and rally name the structure, not the selection', () => {
    const g = setup();
    g.selection.add(3);
    g.control.handle({ type: 'train', structure: 9, unitType: 4 });
    g.control.handle({ type: 'cancelTrain', structure: 9 });
    g.control.handle({ type: 'rally', structure: 9, point: { x: 10.5, y: 20 } });
    expect(g.sent).toEqual([
      { playerId: 0, type: CommandType.Train, squadIds: [9], x: 0, z: 0, arg: 4, flags: 0 },
      { playerId: 0, type: CommandType.CancelTrain, squadIds: [9], x: 0, z: 0, arg: 0, flags: 0 },
      {
        playerId: 0,
        type: CommandType.Rally,
        squadIds: [9],
        x: 2688,
        z: 5120,
        arg: 0,
        flags: 0,
      },
    ]);
  });

  it('halt goes to the selected squads and does nothing with none', () => {
    const g = setup();
    g.control.handle({ type: 'halt' });
    expect(g.sent).toEqual([]);
    g.selection.add(5);
    g.control.handle({ type: 'halt' });
    expect(g.sent[0]?.type).toBe(CommandType.Halt);
    expect(g.sent[0]?.squadIds).toEqual([5]);
  });
});

describe('order control', () => {
  it('does nothing with an empty selection', () => {
    const { control, sent, tracker } = setup();
    control.handle({ type: 'contextCommand', point: { x: 10, y: 10 }, queued: false });
    expect(sent).toEqual([]);
    expect(tracker.version).toBe(0);
  });

  it('a click on ground is a move, on an enemy an attack-move, both in Q8 metres', () => {
    const g = setup();
    g.selection.add(4);
    g.selection.add(7);
    g.control.handle({ type: 'contextCommand', point: { x: 10.5, y: 20 }, queued: false });
    expect(g.sent).toEqual([
      {
        playerId: 0,
        type: CommandType.Move,
        squadIds: [4, 7],
        x: 2688,
        z: 5120,
        arg: 0xffff,
        flags: 0,
      },
    ]);
    const e = setup('enemy');
    e.selection.add(1);
    e.control.handle({ type: 'contextCommand', point: { x: 1, y: 1 }, queued: true });
    expect(e.sent[0]?.type).toBe(CommandType.AttackMove);
    expect(e.sent[0]?.flags).toBe(CMD_QUEUE);
    expect(e.tracker.kind(1, 0)).toBe(OrderKind.AttackMove);
  });

  it('keeps targets on the map', () => {
    const g = setup();
    g.selection.add(0);
    g.control.handle({ type: 'attackMove', point: { x: -50, y: 5000 }, queued: false });
    expect(g.sent[0]?.x).toBe(0);
    expect(g.sent[0]?.z).toBe(1000 * 256);
  });

  it('face-drag moves to the start, faces along the drag and carries the length as frontage', () => {
    const g = setup();
    g.selection.add(2);
    // Dragging east (+x): heading is a quarter turn clockwise from north.
    g.control.handle({
      type: 'faceDrag',
      from: { x: 100, y: 100 },
      to: { x: 140, y: 100 },
      queued: false,
    });
    const c = g.sent[0]!;
    expect(c.type).toBe(CommandType.Face);
    expect(c.x).toBe(100 * 256);
    expect(c.arg).toBe(0x4000);
    expect(c.flags >> FRONTAGE_FLAG_SHIFT).toBe(20); // 40 m in 2 m steps
    expect(c.flags & CMD_QUEUE).toBe(0);
    // A drag that ends where it began is a plain move.
    g.control.handle({
      type: 'faceDrag',
      from: { x: 5, y: 5 },
      to: { x: 5, y: 5 },
      queued: false,
    });
    expect(g.sent[1]?.type).toBe(CommandType.Move);
  });

  it('bradsOf points the way the sim reads headings (0 is north, clockwise)', () => {
    expect(bradsOf(0, -1)).toBe(0);
    expect(bradsOf(1, 0)).toBe(0x4000);
    expect(bradsOf(0, 1)).toBe(0x8000);
    expect(bradsOf(-1, 0)).toBe(0xc000);
  });

  it('a painted path becomes a replace-then-queue chain of waypoints, capped', () => {
    const g = setup();
    g.selection.add(3);
    const points = Array.from({ length: 40 }, (_, i) => ({ x: i * 5, y: 50 }));
    g.control.handle({ type: 'paintPath', points, queued: false });
    expect(g.sent).toHaveLength(MAX_PATH_WAYPOINTS);
    expect(g.sent[0]?.flags).toBe(0);
    expect(g.sent.slice(1).every((c) => c.flags === CMD_QUEUE)).toBe(true);
    expect(g.sent[MAX_PATH_WAYPOINTS - 1]?.x).toBe(39 * 5 * 256);
    expect(g.tracker.length(3)).toBe(MAX_PATH_WAYPOINTS);
  });

  it('stance and formation carry their id and need a selection', () => {
    const g = setup();
    g.control.handle({ type: 'stance', id: 1 });
    expect(g.sent).toEqual([]);
    g.selection.add(9);
    g.control.handle({ type: 'stance', id: 1 });
    g.control.handle({ type: 'formation', id: 2 });
    expect(g.sent.map((c) => [c.type, c.arg])).toEqual([
      [CommandType.Stance, 1],
      [CommandType.Formation, 2],
    ]);
  });

  it('a selection larger than one command holds is split, never refused', () => {
    const g = setup();
    for (let i = 0; i < MAX_COMMAND_SQUADS + 10; i++) g.selection.add(i);
    g.control.handle({ type: 'contextCommand', point: { x: 1, y: 1 }, queued: false });
    expect(g.sent.map((c) => c.squadIds.length)).toEqual([MAX_COMMAND_SQUADS, 10]);
  });

  it('hold sends Hold and clears the tracked orders', () => {
    const g = setup();
    g.selection.add(5);
    g.control.handle({ type: 'contextCommand', point: { x: 1, y: 1 }, queued: false });
    holdSelected(g.ctx);
    expect(g.sent[1]?.type).toBe(CommandType.Hold);
    expect(g.tracker.length(5)).toBe(0);
  });
});

describe('order tracker', () => {
  function table(centres: Record<number, [number, number]>): SquadTable {
    return {
      has: (id: number) => id in centres,
      centreX: (id: number) => centres[id]![0],
      centreZ: (id: number) => centres[id]![1],
    } as unknown as SquadTable;
  }

  it('replaces by default, appends when queued, and caps at the sim ring size', () => {
    const t = createOrderTracker();
    t.record([1], OrderKind.Move, 10, 10, false);
    t.record([1], OrderKind.AttackMove, 20, 20, true);
    expect(t.length(1)).toBe(2);
    t.record([1], OrderKind.Move, 30, 30, false);
    expect(t.length(1)).toBe(1);
    for (let i = 0; i < 20; i++) t.record([1], OrderKind.Move, i, i, true);
    expect(t.length(1)).toBe(8);
  });

  it('drops an order on arrival, when the squad is gone, and when it stands still', () => {
    const t = createOrderTracker();
    t.record([1, 2, 3], OrderKind.Move, 100, 100, false);
    t.record([1], OrderKind.Move, 200, 100, true);
    t.onSnapshot(table({ 1: [98, 100], 2: [0, 0] }), 1); // 1 arrived, 3 is gone
    expect(t.length(1)).toBe(1);
    expect(t.x(1, 0)).toBe(200);
    expect(t.length(3)).toBe(0);
    for (let i = 0; i < 20; i++) t.onSnapshot(table({ 2: [0, 0] }), 5); // paused: time not moving
    expect(t.length(2)).toBe(1);
    for (let i = 0; i < 13; i++) t.onSnapshot(table({ 2: [0, 0] }), 6 + i);
    expect(t.length(2)).toBe(0); // stood still while time passed
  });

  it('counts time in sim ticks, so a few big snapshots age an order like many small ones', () => {
    const t = createOrderTracker();
    t.record([1], OrderKind.Move, 1000, 1000, false);
    // A slow runner or x2 sends one snapshot per several ticks; the squad wanders without getting nearer.
    let tick = 0;
    for (let i = 0; i < 40; i++) {
      tick += 8; // 320 ticks in 40 snapshots
      const w = i % 2 === 0 ? 0 : 30; // moves more than the still limit, so only staleness can drop it
      t.onSnapshot(table({ 1: [w, 0] }), tick);
      if (tick < 300) expect(t.length(1)).toBe(1);
    }
    expect(t.length(1)).toBe(0);
  });

  it('counts a slow shuffle near the goal as still, but not far from it', () => {
    const t = createOrderTracker();
    t.record([1, 2], OrderKind.Move, 100, 100, false);
    for (let i = 0; i < 20; i++) {
      const w = i % 2 === 0 ? 0 : 0.15; // jitters 0.15 m a snapshot
      t.onSnapshot(table({ 1: [94 + w, 100], 2: [20 + w, 100] }), 1 + i); // 6 m away, 80 m away
    }
    expect(t.length(1)).toBe(0);
    expect(t.length(2)).toBe(1);
  });

  it('drops an order the squad came near and then walked away from', () => {
    const t = createOrderTracker();
    t.record([1, 2], OrderKind.Move, 100, 100, false);
    // 1 gets to 5 m and is sent on elsewhere; 2 is simply far and heading somewhere else.
    for (const [a, b] of [
      [80, 20],
      [90, 21],
      [95, 22],
      [92, 23],
      [88, 24],
      [85, 25],
    ] as const) {
      t.onSnapshot(table({ 1: [a, 100], 2: [b, 100] }), a);
    }
    expect(t.length(1)).toBe(0);
    expect(t.length(2)).toBe(1);
  });

  it('drops an order a squad has made no progress on for a long time, but not a slow approach', () => {
    const t = createOrderTracker();
    t.record([1, 2], OrderKind.Move, 500, 100, false);
    // 1 hovers 60 m out, never coming nearer; 2 creeps in at 3 m per 100 snapshots.
    for (let i = 0; i < 400; i++) {
      const w = i % 2 === 0 ? 0 : 5;
      t.onSnapshot(table({ 1: [440 + w, 100 + w], 2: [200 + (i / 100) * 3, 100 + w] }), 1 + i);
      if (i === 100) expect(t.length(1)).toBe(1);
    }
    expect(t.length(1)).toBe(0);
    expect(t.length(2)).toBe(1);
  });
});
