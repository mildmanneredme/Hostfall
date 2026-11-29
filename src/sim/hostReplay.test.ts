import { describe, expect, it } from 'vitest';
import { CommandType } from './commands';
import { SimHost } from './host';
import type { Replay } from './core/replay';
import type { FromWorker, InitMessage } from './protocol';
import { SnapshotReader } from './snapshot';

/** A sandbox match through the worker's own host: recorded when it ends, played back from its log. */

const base: InitMessage = {
  type: 'init',
  seed: 3,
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
    /** One tick: a pump per 100 ms; the snapshot buffer goes straight back to the pool. */
    tick(): void {
      clock += 100;
      host.pump();
      const m = sent.at(-1);
      if (m?.type === 'snapshot') host.handle({ type: 'recycle', buffer: m.buffer });
    },
  };
}

function lastHash(sent: FromWorker[]): number {
  for (let i = sent.length - 1; i >= 0; i--) {
    const m = sent[i];
    if (m?.type === 'snapshot') return m.ui.hash;
  }
  return -1;
}

function myFirstSquad(sent: FromWorker[]): number {
  for (let i = sent.length - 1; i >= 0; i--) {
    const m = sent[i];
    if (m?.type !== 'snapshot') continue;
    const r = new SnapshotReader(m.buffer.slice(0));
    for (let s = 0; s < r.soldierCount; s++) if (r.owner(s) === 0) return r.squadId(s);
  }
  return -1;
}

describe('replays through the host', () => {
  it('sends the match once it is decided, and playing it back reaches the same state', () => {
    const a = start(base);
    a.tick();
    const squad = myFirstSquad(a.sent);
    expect(squad).toBeGreaterThanOrEqual(0);
    let replay: Replay | null = null;
    let winner = -1;
    let sentReplays = 0;
    for (let n = 1; n < 30_000 && replay === null; n++) {
      if (n % 400 === 0) {
        // The player keeps giving one squad orders; they must be in the log.
        a.host.handle({
          type: 'command',
          command: {
            tick: 0,
            playerId: 0,
            type: CommandType.Move,
            squadIds: [squad],
            x: (60 + (n % 800) / 10) * 256,
            z: 100 * 256,
            arg: 0,
            flags: 0,
          },
          stamp: true,
        });
      }
      a.tick();
      for (const m of a.sent) {
        if (m.type === 'replay') {
          replay = m.replay;
          winner = m.winner;
          sentReplays++;
        }
      }
    }
    expect(replay).not.toBeNull();
    const rec = replay as unknown as Replay;
    expect(winner).toBeGreaterThanOrEqual(0);
    expect(rec.commands.length).toBeGreaterThan(0);
    // Keep running: the replay is sent once, not at every snapshot after the win.
    for (let k = 0; k < 20; k++) a.tick();
    expect(a.sent.filter((m) => m.type === 'replay')).toHaveLength(sentReplays);

    const b = start({
      ...base,
      playback: { commands: rec.commands, checkpoints: rec.checkpoints },
    });
    // The player's own orders are ignored during playback.
    b.host.handle({
      type: 'command',
      command: {
        tick: 0,
        playerId: 0,
        type: CommandType.Move,
        squadIds: [squad],
        x: 1,
        z: 1,
        arg: 0,
        flags: 0,
      },
      stamp: true,
    });
    for (let n = 0; n < rec.ticks; n++) b.tick();
    const wanted = rec.checkpoints.at(-1) as [number, number];
    // Hashes ride in the snapshots every 50 ticks: compare the last checkpoint of the recording.
    expect(lastHashAt(b.sent, wanted[0])).toBe(wanted[1]);
    expect(b.sent.some((m) => m.type === 'replay')).toBe(false);
    expect(lastDrifted(b.sent)).toBe(false);

    // The same log played without its orders stops matching the recording, and says so.
    const c = start({ ...base, playback: { commands: [], checkpoints: rec.checkpoints } });
    for (let n = 0; n < rec.ticks; n++) c.tick();
    expect(lastDrifted(c.sent)).toBe(true);
    expect(lastHash(b.sent)).not.toBe(-1);
  }, 240_000);
});

function lastDrifted(sent: FromWorker[]): boolean {
  for (let i = sent.length - 1; i >= 0; i--) {
    const m = sent[i];
    if (m?.type === 'snapshot') return m.ui.replayDrifted;
  }
  throw new Error('no snapshot');
}

function lastHashAt(sent: FromWorker[], tick: number): number {
  for (const m of sent) if (m.type === 'snapshot' && m.tick === tick) return m.ui.hash;
  return -1;
}
