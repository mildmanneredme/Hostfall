import { describe, expect, it } from 'vitest';
import { CommandType } from '../src/sim/commands';
import { SimHost } from '../src/sim/host';
import type { Replay } from '../src/sim/core/replay';
import { mergeAutosave } from '../src/app/autosaveStore';
import type { FromWorker, InitMessage } from '../src/sim/protocol';
import { SnapshotReader } from '../src/sim/snapshot';

/** Resuming a saved match: re-running its autosaved log lands on the same state, and play goes on identically. */

const base: InitMessage = {
  type: 'init',
  seed: 5,
  scenario: 'sandbox',
  soldiers: 1000,
  difficulty: 'hard',
  aiSeat: 1,
  mapId: 'open-field',
  slowMs: 0,
};

function start(message: InitMessage) {
  let clock = 1000;
  const sent: FromWorker[] = [];
  const host = new SimHost(
    (m) => void sent.push(m),
    () => clock,
  );
  host.handle(message);
  return {
    host,
    sent,
    tick(): void {
      clock += 100;
      host.pump();
      const m = sent.at(-1);
      if (m?.type === 'snapshot') host.handle({ type: 'recycle', buffer: m.buffer });
    },
  };
}

function firstSquad(sent: FromWorker[]): number {
  for (let i = sent.length - 1; i >= 0; i--) {
    const m = sent[i];
    if (m?.type !== 'snapshot') continue;
    const r = new SnapshotReader(m.buffer.slice(0));
    for (let s = 0; s < r.soldierCount; s++) if (r.owner(s) === 0) return r.squadId(s);
  }
  return -1;
}

function hashAt(sent: FromWorker[], tick: number): number {
  for (const m of sent) if (m.type === 'snapshot' && m.tick === tick) return m.ui.hash;
  return -1;
}

/** The same scripted orders, keyed by the sim tick they are given on. */
function order(host: SimHost, squad: number, n: number): void {
  if (n % 40 !== 7) return;
  host.handle({
    type: 'command',
    command: {
      tick: 0,
      playerId: 0,
      type: CommandType.Move,
      squadIds: [squad],
      x: (60 + (n % 90)) * 256,
      z: (90 + (n % 50)) * 256,
      arg: 0,
      flags: 0,
    },
    stamp: true,
  });
}

function logOf(sent: FromWorker[], upTo: number): Replay | null {
  let log: Replay | null = null;
  for (const m of sent) {
    if (m.type === 'autosave' && m.ticks <= upTo) log = mergeAutosave(log, m);
  }
  return log;
}

describe('resume', () => {
  it('re-runs an autosaved log to the same state and carries on identically', () => {
    const a = start(base);
    a.tick();
    const squad = firstSquad(a.sent);
    expect(squad).toBeGreaterThanOrEqual(0);
    // `a.tick()` above ran tick 1; keep the order script keyed by the tick about to run.
    for (let n = 2; n <= 600; n++) {
      order(a.host, squad, n);
      a.tick();
    }
    const log = logOf(a.sent, 300) as Replay;
    expect(log.ticks).toBe(300);
    expect(log.commands.length).toBeGreaterThan(0);

    const b = start({
      ...base,
      resume: { commands: log.commands, checkpoints: log.checkpoints, ticks: log.ticks },
    });
    // The first pump re-runs the whole log (the fake clock never runs out the slice) and parks paused.
    b.host.pump();
    expect(b.host.tick).toBe(300);
    b.tick();
    const first = b.sent.find((m) => m.type === 'snapshot');
    expect(first?.type === 'snapshot' && first.ui.paused).toBe(true);
    expect(b.sent.some((m) => m.type === 'resumeFailed')).toBe(false);
    expect(hashAt(a.sent, 300)).not.toBe(-1);
    expect(hashAt(b.sent, 300)).toBe(hashAt(a.sent, 300));

    // Orders typed while it is parked are ignored by the catch-up but not afterwards: unpause and go on.
    b.host.handle({ type: 'pause', paused: false });
    for (let n = 301; n <= 600; n++) {
      order(b.host, squad, n);
      b.tick();
    }
    expect(hashAt(b.sent, 600)).toBe(hashAt(a.sent, 600));
    expect(hashAt(b.sent, 600)).not.toBe(-1);
    // The resumed match's own log is the uninterrupted one.
    const after = logOf(b.sent, 600) as Replay;
    const want = logOf(a.sent, 600) as Replay;
    expect(after.commands).toEqual(want.commands);
    expect(after.checkpoints).toEqual(want.checkpoints);
  }, 120_000);

  it('gives up when the saved match no longer re-runs the same', () => {
    const a = start(base);
    a.tick();
    for (let n = 2; n <= 200; n++) a.tick();
    const log = logOf(a.sent, 200) as Replay;
    const bad = log.checkpoints.map(([t, h]) => [t, h ^ 1] as [number, number]);
    const b = start({ ...base, resume: { commands: log.commands, checkpoints: bad, ticks: 200 } });
    b.host.pump();
    expect(b.sent.some((m) => m.type === 'resumeFailed')).toBe(true);
    expect(b.sent.some((m) => m.type === 'snapshot')).toBe(false);
  }, 60_000);

  it('streams the log in pieces that merge to the whole', () => {
    const a = start(base);
    a.tick();
    const squad = firstSquad(a.sent);
    for (let n = 2; n <= 450; n++) {
      order(a.host, squad, n);
      a.tick();
    }
    const msgs = a.sent.filter((m) => m.type === 'autosave');
    expect(msgs.length).toBeGreaterThanOrEqual(4);
    // Repeating a message changes nothing.
    let log: Replay | null = null;
    for (const m of msgs) log = mergeAutosave(mergeAutosave(log, m), m);
    const total = msgs.reduce((n, m) => n + m.commands.length, 0);
    expect((log as Replay).commands).toHaveLength(total);
  }, 60_000);
});
