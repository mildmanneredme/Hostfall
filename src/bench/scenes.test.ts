import { describe, expect, it } from 'vitest';
import { createSnapshotBuffer, FLAG_FRESH, SnapshotReader, SnapshotWriter } from '../sim/snapshot';
import { LIVE_SCENES, SCENE_NAMES } from './params';
import { createScene } from './scenes';

const MAP = 384;

function snapshot(name: (typeof SCENE_NAMES)[number], soldiers: number, tick: number) {
  const scene = createScene(name, soldiers, MAP);
  const buffer = createSnapshotBuffer();
  const writer = new SnapshotWriter(buffer);
  scene.write(writer, tick);
  const reader = new SnapshotReader(buffer);
  return { scene, reader, buffer };
}

// `march` runs on the sim worker; its snapshots are covered by the host and e2e tests.
const SCRIPTED = SCENE_NAMES.filter((n) => !LIVE_SCENES.includes(n));

describe.each(['march', 'swarm'] as const)('%s scene', (name) => {
  it('is live and reports whole squads, capped at the soldier capacity', () => {
    const scene = createScene(name, 10_000, MAP);
    expect(scene.live).toBe(true);
    expect(scene.soldiers).toBe(10_000);
    expect(createScene(name, 999_999, MAP).soldiers).toBeLessThanOrEqual(16_300);
    expect(createScene(name, 0, MAP).soldiers).toBe(0);
  });
});

describe.each(SCRIPTED)('%s scene', (name) => {
  it('writes the soldiers it reports, with unique uids inside capacity, sorted by type', () => {
    const { scene, reader } = snapshot(name, 10_000, 5);
    expect(reader.soldierCount).toBe(scene.soldiers);
    expect(scene.soldiers).toBeGreaterThan(9_000);
    const uids = new Set<number>();
    let lastType = 0;
    for (let i = 0; i < reader.soldierCount; i++) {
      uids.add(reader.uid(i));
      expect(reader.uid(i)).toBeLessThan(16384);
      expect(reader.unitType(i)).toBeGreaterThanOrEqual(lastType);
      lastType = reader.unitType(i);
      expect(reader.x(i)).toBeGreaterThanOrEqual(0);
      expect(reader.x(i)).toBeLessThanOrEqual(MAP);
    }
    expect(uids.size).toBe(reader.soldierCount);
  });

  it('is deterministic: the same tick writes the same bytes twice', () => {
    const a = snapshot(name, 4_000, 37);
    const b = snapshot(name, 4_000, 37);
    expect(new Uint8Array(a.buffer, 0, 24 + a.reader.soldierCount * 20)).toEqual(
      new Uint8Array(b.buffer, 0, 24 + b.reader.soldierCount * 20),
    );
  });

  it('marks every soldier fresh in tick 0 and none afterwards', () => {
    const first = snapshot(name, 1_000, 0).reader;
    const later = snapshot(name, 1_000, 1).reader;
    for (let i = 0; i < first.soldierCount; i++) {
      expect(first.flags(i) & FLAG_FRESH).toBe(FLAG_FRESH);
      expect(later.flags(i) & FLAG_FRESH).toBe(0);
    }
  });

  it('never writes more than the capacity, whatever is asked', () => {
    expect(snapshot(name, 16_300, 3).reader.soldierCount).toBeLessThanOrEqual(16_300);
    expect(snapshot(name, 0, 3).reader.soldierCount).toBe(0);
  });
});

describe('clash scene', () => {
  const states = (tick: number) => {
    const { reader } = snapshot('clash', 10_000, tick);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < reader.soldierCount; i++) counts[reader.animState(i)]!++;
    return counts;
  };

  it('walks, then fights, then soldiers fall', () => {
    const early = states(0); // a run opens two seconds before contact: still marching
    expect(early[1]).toBeGreaterThan(9_000);
    expect(early[3]).toBe(0);
    const fighting = states(100); // 10 s on: in the fight, casualties still growing
    expect(fighting[2]).toBeGreaterThan(0);
    expect(fighting[3]).toBeGreaterThan(0);
    const late = states(500); // casualties have reached their cap
    expect(late[3]).toBeGreaterThan(fighting[3]!);
  });

  it('armies close in on each other and stop at contact', () => {
    const meanX = (tick: number, owner: number) => {
      const { reader } = snapshot('clash', 4_000, tick);
      let sum = 0;
      let n = 0;
      for (let i = 0; i < reader.soldierCount; i++) {
        if (reader.owner(i) !== owner) continue;
        sum += reader.x(i);
        n++;
      }
      return sum / n;
    };
    expect(meanX(100, 0)).toBeGreaterThan(meanX(0, 0));
    expect(meanX(100, 1)).toBeLessThan(meanX(0, 1));
    expect(meanX(600, 0)).toBeCloseTo(meanX(400, 0), 5);
  });

  it('stops with the front squads apart rather than overlapping', () => {
    const { reader } = snapshot('clash', 10_000, 600);
    let maxA = -Infinity;
    let minB = Infinity;
    for (let i = 0; i < reader.soldierCount; i++) {
      if (reader.owner(i) === 0) maxA = Math.max(maxA, reader.x(i));
      else minB = Math.min(minB, reader.x(i));
    }
    expect(minB - maxA).toBeGreaterThan(5);
    expect(minB - maxA).toBeLessThan(15);
  });
});

describe('pan scene', () => {
  it('holds the battle still so only the camera moves', () => {
    const a = snapshot('pan', 4_000, 50).reader;
    const b = snapshot('pan', 4_000, 300).reader;
    for (let i = 0; i < a.soldierCount; i += 97) {
      expect(a.x(i)).toBe(b.x(i));
      expect(a.z(i)).toBe(b.z(i));
      expect(a.animState(i)).toBe(b.animState(i));
    }
  });
});

describe('pan scene camera', () => {
  // The e2e run samples the sweep by wall time and cannot rely on a slow runner drawing enough
  // frames, so the sweep itself is checked here: Strategic at the ends, Close in the middle.
  const stops = { Close: 28, Battle: 80, Theatre: 160, Strategic: 384 };
  const widthAt = (elapsed: number) => {
    let width = -1;
    const camera = {
      zoomStops: () => stops,
      setWidth: (w: number) => void (width = w),
      panTo: () => undefined,
    };
    createScene('pan', 1_000, MAP).camera(elapsed, 8, camera as never);
    return width;
  };
  it('starts and ends at Strategic and reaches Close halfway', () => {
    expect(widthAt(0)).toBeCloseTo(stops.Strategic);
    expect(widthAt(8)).toBeCloseTo(stops.Strategic);
    expect(widthAt(4)).toBeCloseTo(stops.Close);
  });
  it('passes through Battle and Theatre widths on the way down', () => {
    const widths = Array.from({ length: 41 }, (_, i) => widthAt(i * 0.1));
    for (const stop of [stops.Battle, stops.Theatre]) {
      expect(widths.some((w) => Math.abs(w - stop) < 8)).toBe(true);
    }
  });
});

describe('vista scene', () => {
  it('is the frozen fight, identical on every tick, framed at a named zoom stop', () => {
    const a = snapshot('vista', 4_000, 1).reader;
    const b = snapshot('vista', 4_000, 400).reader;
    for (let i = 0; i < a.soldierCount; i += 89) {
      expect(a.x(i)).toBe(b.x(i));
      expect(a.animState(i)).toBe(b.animState(i));
    }
  });
});

describe('clash factions', () => {
  it('gives each army its own faction in ascending unit type order', () => {
    const scene = createScene('clash', 10_000, MAP, 'fit', ['skein', 'kilnborn']);
    const buffer = createSnapshotBuffer();
    scene.write(new SnapshotWriter(buffer), 3);
    const reader = new SnapshotReader(buffer);
    let last = 0;
    const typesByArmy: Set<number>[] = [new Set(), new Set()];
    for (let i = 0; i < reader.soldierCount; i++) {
      const type = reader.unitType(i);
      expect(type).toBeGreaterThanOrEqual(last);
      last = type;
      typesByArmy[reader.owner(i) === 0 ? 0 : 1]!.add(type);
    }
    // Skein is the second faction (types 4 to 7), Kilnborn the third (8 to 11).
    expect([...typesByArmy[0]!].every((t) => t >= 4 && t < 8)).toBe(true);
    expect([...typesByArmy[1]!].every((t) => t >= 8 && t < 12)).toBe(true);
  });
});
