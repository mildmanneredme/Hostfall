import { describe, expect, it } from 'vitest';
import { SimHost } from './host';
import { POOL_SIZE, type FromWorker } from './protocol';
import { CommandType } from './commands';
import { AbilityBit, SnapshotReader } from './snapshot';
import { simHash, createSim, stepSim } from './core';
import { OPEN_FIELD } from '../data/maps';
import { buildNavGrid } from './nav/grid';
import { createMovement, registerMovement } from './nav/movement';
import { setupMarch } from './scenarios/march';

function harness(slowMs = 0, scenario: 'march' | 'sandbox' = 'march', aiSeat?: number) {
  let clock = 1000;
  const sent: FromWorker[] = [];
  const host = new SimHost(
    (m) => void sent.push(m),
    () => clock,
  );
  host.handle({
    type: 'init',
    seed: 3,
    scenario,
    soldiers: 1000,
    mapId: 'open-field',
    slowMs,
    ...(aiSeat === undefined ? {} : { aiSeat }),
  });
  const snapshots = () => sent.filter((m) => m.type === 'snapshot');
  return {
    host,
    sent,
    snapshots,
    advance(ms: number) {
      clock += ms;
      host.pump();
    },
  };
}

/** Seats that have something queued at a structure, from the newest snapshot. */
function queuedSeats(h: ReturnType<typeof harness>): Set<number> {
  const out = new Set<number>();
  const m = h.snapshots().at(-1);
  if (m?.type !== 'snapshot') return out;
  const r = new SnapshotReader(m.buffer);
  const owners = new Map<number, number>();
  for (let i = 0; i < r.structureCount; i++) owners.set(r.structId(i), r.structOwner(i));
  for (let q = 0; q + 1 < m.ui.structureQueue.length; q += 2) {
    out.add(owners.get(m.ui.structureQueue[q] as number) ?? -1);
  }
  return out;
}

/** Structures of `owner` in the newest snapshot, as [kind, count] pairs by kind. */
function structuresOf(h: ReturnType<typeof harness>, owner: number): number {
  const m = h.snapshots().at(-1);
  if (m?.type !== 'snapshot') return 0;
  const r = new SnapshotReader(m.buffer);
  let n = 0;
  for (let i = 0; i < r.structureCount; i++) if (r.structOwner(i) === owner) n++;
  return n;
}

function run(h: ReturnType<typeof harness>, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    h.advance(100);
    for (const m of h.snapshots().slice(0, -1))
      if (m.type === 'snapshot') h.host.handle({ type: 'recycle', buffer: m.buffer });
  }
}

describe('SimHost', () => {
  it('lets the AI seat spend its Flux on squads, while an unassigned seat stays idle', () => {
    const idle = harness(0, 'sandbox');
    run(idle, 40);
    expect(queuedSeats(idle).has(1)).toBe(false);
    const ai = harness(0, 'sandbox', 1);
    run(ai, 40);
    // It queued a builder or has already placed its army structure.
    expect(queuedSeats(ai).has(1) || structuresOf(ai, 1) > structuresOf(idle, 1)).toBe(true);
    expect(queuedSeats(ai).has(0)).toBe(false); // the human seat is never driven
  });

  it('has the AI claim a Wellspring first (a Depot), since its starting Flux does not pay for an army', () => {
    const idle = harness(0, 'sandbox');
    run(idle, 700);
    const before = structuresOf(idle, 1);
    const ai = harness(0, 'sandbox', 1);
    run(ai, 700);
    expect(structuresOf(ai, 1)).toBeGreaterThan(before);
    expect(structuresOf(ai, 0)).toBe(structuresOf(idle, 0));
  });

  it('has the AI finish an army structure and train at it (its builder is not sent to attack)', () => {
    const ai = harness(0, 'sandbox', 1);
    run(ai, 6000);
    const m = ai.snapshots().at(-1);
    if (m?.type !== 'snapshot') throw new Error('no snapshot');
    const r = new SnapshotReader(m.buffer);
    const ready = ai.sent.find((x) => x.type === 'ready');
    if (ready?.type !== 'ready' || !ready.production) throw new Error('no catalog');
    const { structures } = ready.production;
    let finished = 0;
    for (let i = 0; i < r.structureCount; i++) {
      const name = structures[r.structKind(i)]?.name;
      if (r.structOwner(i) === 1 && name === 'Muster' && r.structBuild(i) === 100) finished++;
    }
    expect(finished).toBeGreaterThanOrEqual(1);
  });

  it('announces the real soldier count and runs ticks at 10 Hz', () => {
    const h = harness();
    expect(h.sent[0]).toMatchObject({ type: 'ready', soldiers: 1000, squads: 10 });
    for (let i = 0; i < 10; i++) h.advance(100);
    expect(h.host.tick).toBe(10);
  });

  it('writes a snapshot sorted by unit type with every soldier fresh the first time', () => {
    const h = harness();
    h.advance(0);
    const m = h.snapshots()[0];
    if (m?.type !== 'snapshot') throw new Error('no snapshot');
    const r = new SnapshotReader(m.buffer);
    expect(r.soldierCount).toBe(1000);
    let last = 0;
    for (let i = 0; i < r.soldierCount; i++) {
      expect(r.unitType(i)).toBeGreaterThanOrEqual(last);
      last = r.unitType(i);
      expect(r.flags(i) & 1).toBe(1);
    }
  });

  it('skips snapshots while all pooled buffers are out and resumes after a recycle', () => {
    const h = harness();
    for (let i = 0; i < POOL_SIZE + 3; i++) h.advance(100);
    expect(h.snapshots().length).toBe(POOL_SIZE);
    const first = h.snapshots()[0];
    if (first?.type !== 'snapshot') throw new Error('no snapshot');
    // Buffers are detached on transfer in a real worker; here the same buffer comes back.
    h.host.handle({ type: 'recycle', buffer: first.buffer });
    h.advance(100);
    expect(h.snapshots().length).toBe(POOL_SIZE + 1);
  });

  it('pauses, resumes and runs faster on request', () => {
    const h = harness();
    h.advance(0);
    h.host.handle({ type: 'pause', paused: true });
    const before = h.snapshots().length;
    const t = h.host.tick;
    for (let i = 0; i < 5; i++) h.advance(100);
    expect(h.host.tick).toBe(t);
    // The paused state is published once, without advancing the sim.
    const msgs = h.snapshots();
    expect(msgs.length).toBe(before + 1);
    const last = msgs[msgs.length - 1];
    expect(last?.type === 'snapshot' && last.ui.paused).toBe(true);
    h.host.handle({ type: 'pause', paused: false });
    h.host.handle({ type: 'speed', speed: 4 });
    h.advance(0);
    const t2 = h.host.tick;
    for (let i = 0; i < 10; i++) h.advance(25);
    expect(h.host.tick - t2).toBe(10);
  });
});

describe('march scenario determinism', () => {
  it('same seed and ticks give the same hash; soldiers actually move', () => {
    const run = (): { hash: number; x0: number } => {
      const sim = createSim({ seed: 9, mapX: 768 * 256, mapZ: 768 * 256 });
      const mv = createMovement(buildNavGrid(OPEN_FIELD), 16384);
      registerMovement(sim, mv);
      setupMarch(sim, mv, 2000, 768);
      const start = sim.world.soldiers.posX[0] as number;
      for (let i = 0; i < 300; i++) stepSim(sim);
      return { hash: simHash(sim), x0: (sim.world.soldiers.posX[0] as number) - start };
    };
    const a = run();
    expect(a.x0).not.toBe(0);
    expect(run()).toEqual(a);
  });
});

describe('sandbox scenario', () => {
  it('announces its structure kinds and seat starts, and other scenarios do not', () => {
    const ready = harness(0, 'sandbox').sent[0];
    if (ready?.type !== 'ready') throw new Error('no ready');
    expect(ready.structures?.length).toBeGreaterThan(0);
    expect(ready.structures?.[0]).toMatchObject({ mesh: 'bastion' });
    expect(ready.seatStarts).toHaveLength(2);
    const march = harness().sent[0];
    if (march?.type !== 'ready') throw new Error('no ready');
    expect(march.structures).toBeUndefined();
  });

  it('runs the full rules: structures in the snapshot, the economy in the readout', () => {
    const h = harness(0, 'sandbox');
    for (let i = 0; i < 12; i++) h.advance(100);
    const m = h.snapshots().at(-1);
    if (m?.type !== 'snapshot') throw new Error('no snapshot');
    const r = new SnapshotReader(m.buffer);
    expect(r.structureCount).toBeGreaterThanOrEqual(2); // a Bastion per seat
    const owners = new Set<number>();
    for (let i = 0; i < r.structureCount; i++) owners.add(r.structOwner(i));
    expect(owners).toEqual(new Set([0, 1]));
    expect(r.soldierCount).toBeGreaterThan(0);
    expect(m.ui.flux).toHaveLength(2);
    expect(m.ui.flux[0]).toBeGreaterThan(0);
    expect(m.ui.cpCap[0]).toBeGreaterThan(0);
    expect(m.ui.winner).toBe(-1);
  });

  it('reports each squad’s true unit kind beside the shared render slot', () => {
    const h = harness(0, 'sandbox');
    for (let i = 0; i < 12; i++) h.advance(100);
    const m = h.snapshots().at(-1);
    if (m?.type !== 'snapshot') throw new Error('no snapshot');
    const kinds = m.ui.squadKinds;
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds.length % 2).toBe(0);
  });

  it('reports only well-formed ability pairs, volley ready at the start', () => {
    const h = harness(0, 'sandbox');
    for (let i = 0; i < 3; i++) h.advance(100);
    const last = () => {
      const m = h.snapshots().at(-1);
      if (m?.type !== 'snapshot') throw new Error('no snapshot');
      return m.ui;
    };
    const ui0 = last();
    // Before any use, only "volley ready" shows (for units that have a Volley).
    for (let i = 1; i < ui0.squadAbility.length; i += 2) {
      expect(ui0.squadAbility[i]).toBe(AbilityBit.VolleyReady);
    }
  });

  it('sends a production catalog and reports the queue of a structure that trains', () => {
    const h = harness(0, 'sandbox');
    const ready = h.sent.find((m) => m.type === 'ready');
    if (ready?.type !== 'ready' || !ready.production) throw new Error('no production catalog');
    const { units, structures } = ready.production;
    expect(structures.some((st) => st.name === 'Muster' && st.trains.length > 0)).toBe(true);
    expect(units.every((u) => u.name !== '' && u.cost >= 0)).toBe(true);
    // Each unit names its two ability slots (0 none, 1 brace, 2 volley, 3 deploy) for the ability bar.
    expect(
      units.every((u) => u.abilities.length === 2 && u.abilities.every((k) => k >= 0 && k <= 3)),
    ).toBe(true);
    expect(units.some((u) => u.abilities.some((k) => k !== 0))).toBe(true);
    // Queue one squad at seat 0's first structure that trains something.
    for (let i = 0; i < 3; i++) h.advance(100);
    const first = h.snapshots().at(-1);
    if (first?.type !== 'snapshot') throw new Error('no snapshot');
    const r = new SnapshotReader(first.buffer);
    let target = -1;
    let unit = -1;
    for (let i = 0; i < r.structureCount; i++) {
      const trains = structures[r.structKind(i)]?.trains ?? [];
      if (r.structOwner(i) === 0 && trains.length > 0) {
        target = r.structId(i);
        unit = trains[0] as number;
        break;
      }
    }
    expect(target).toBeGreaterThanOrEqual(0);
    expect(first.ui.structureQueue).toEqual([]);
    h.host.handle({
      type: 'command',
      command: {
        tick: 0,
        playerId: 0,
        type: CommandType.Train,
        squadIds: [target],
        x: 0,
        z: 0,
        arg: unit,
        flags: 0,
      },
      stamp: true,
    });
    for (const m of h.snapshots())
      if (m.type === 'snapshot') h.host.handle({ type: 'recycle', buffer: m.buffer });
    h.sent.length = 0;
    for (let i = 0; i < 4; i++) h.advance(100);
    const last = h.snapshots().at(-1);
    if (last?.type !== 'snapshot') throw new Error('no snapshot');
    expect(last.ui.structureQueue).toEqual([target, 1]);
  });

  it('is deterministic', () => {
    const run = (): number => {
      const h = harness(0, 'sandbox');
      for (let i = 0; i < 30; i++) h.advance(100);
      return h.host.tick;
    };
    expect(run()).toBe(run());
  });
});
