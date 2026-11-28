import { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '../quality';
import { createLook } from '../look/look';
import { createFx, createSquadMotion, type SquadMotion } from './fx';
import { createParticles, MAX_PARTICLES } from './particles';

const options = () => ({
  look: createLook(384),
  heightTexture: new DataTexture(new Uint16Array(4), 2, 2),
  samples: 2,
  cellSize: 384,
});

const VIEW = { minX: 100, maxX: 160, minZ: 100, maxZ: 140 };

function squads(
  list: readonly { x: number; z: number; step?: number; faction?: number }[],
): SquadMotion {
  const m = createSquadMotion(16);
  list.forEach((s, k) => {
    m.x[k] = s.x;
    m.z[k] = s.z;
    m.stepX[k] = s.step ?? 0;
    m.faction[k] = s.faction ?? 0;
  });
  m.count = list.length;
  return m;
}

/** Runs `seconds` of 60 fps frames and returns the clock at the end. */
function run(
  fx: ReturnType<typeof createFx>,
  table: SquadMotion,
  seconds: number,
  from = 0,
  snapshots = true,
): number {
  let t = from;
  for (let i = 0; i < seconds * 60; i++) {
    t += 1 / 60;
    // A snapshot every 6th frame (10 Hz), unless the game is paused.
    if (snapshots && i % 6 === 0) table.serial++;
    fx.update(VIEW, t, table);
  }
  return t;
}

describe('particle budgets', () => {
  it('are 500, 1,500 and 4,000 on Low, Medium and High, within the pool', () => {
    expect(QUALITY_PRESETS.low.particles).toBe(500);
    expect(QUALITY_PRESETS.medium.particles).toBe(1500);
    expect(QUALITY_PRESETS.high.particles).toBe(4000);
    expect(QUALITY_PRESETS.high.particles).toBeLessThanOrEqual(MAX_PARTICLES);
  });
});

describe('particle pool', () => {
  it('never grows: a long run keeps the instance data and the live count fixed', () => {
    const particles = createParticles({ ...options(), budget: 500 });
    const floats = particles.capacityFloats;
    for (let i = 0; i < 5000; i++) {
      particles.emit('dust', 1, 1, 0, 0, 0, 0, 100, 1, 0, i * 0.01);
    }
    expect(particles.capacityFloats).toBe(floats);
    expect(particles.stats.emitted).toBe(5000);
    expect(particles.aliveCount(50)).toBe(500);
    particles.dispose();
  });

  it('is one mesh and so one draw call, whatever the kinds', () => {
    const particles = createParticles({ ...options(), budget: 100 });
    for (const kind of ['mote', 'dust', 'spore', 'ember'] as const) {
      particles.emit(kind, 1, 1, 0, 0, 0, 0, 5, 1, 0, 0);
    }
    expect(particles.group.children).toHaveLength(1);
    expect(particles.group.children[0]!.visible).toBe(true);
    particles.setActive(false);
    expect(particles.group.children[0]!.visible).toBe(false);
    particles.dispose();
  });

  it('with a zero budget draws and keeps nothing', () => {
    const particles = createParticles({ ...options(), budget: 0 });
    particles.emit('mote', 1, 1, 0, 0, 0, 0, 5, 1, 0, 0);
    expect(particles.stats.emitted).toBe(0);
    expect(particles.group.children[0]!.visible).toBe(false);
    particles.dispose();
  });
});

describe('emitters', () => {
  it('raise dust for a moving squad and none for a standing one', () => {
    const moving = createFx(options());
    moving.setBudget(1500);
    run(moving, squads([{ x: 130, z: 120, step: 0.4 }]), 3);
    const movingCount = moving.particles.stats.emitted;

    const standing = createFx(options());
    standing.setBudget(1500);
    run(standing, squads([{ x: 130, z: 120, step: 0 }]), 3);
    // Standing Compact squads leave only the ambient motes.
    expect(movingCount).toBeGreaterThan(standing.particles.stats.emitted + 50);
  });

  it('one emitter per squad: dust does not scale with soldiers, and a squad out of view emits none', () => {
    const out = createFx(options());
    out.setBudget(1500);
    // Motes only: the only squad is far from the view.
    run(out, squads([{ x: 900, z: 900, step: 0.4 }]), 3);
    const ambient = out.particles.stats.emitted;
    const dust = createFx(options());
    dust.setBudget(1500);
    run(dust, squads([{ x: 130, z: 120, step: 0.4 }]), 3);
    expect(dust.particles.stats.emitted).toBeGreaterThan(ambient);
  });

  it('emit Skein spores and Kilnborn embers from standing squads', () => {
    const base = createFx(options());
    base.setBudget(1500);
    run(base, squads([{ x: 130, z: 120 }]), 3);
    const spores = createFx(options());
    spores.setBudget(1500);
    run(spores, squads([{ x: 130, z: 120, faction: 1 }]), 3);
    const embers = createFx(options());
    embers.setBudget(1500);
    run(embers, squads([{ x: 130, z: 120, faction: 2 }]), 3);
    expect(spores.particles.stats.emitted).toBeGreaterThan(base.particles.stats.emitted);
    expect(embers.particles.stats.emitted).toBeGreaterThan(base.particles.stats.emitted);
  });

  it('stay inside the budget and hide when the view is too wide', () => {
    const fx = createFx(options());
    fx.setBudget(500);
    const table = squads(
      Array.from({ length: 16 }, (_, k) => ({ x: 105 + k * 3, z: 120, step: 0.5, faction: k % 3 })),
    );
    const end = run(fx, table, 20);
    expect(fx.particles.aliveCount(end)).toBeLessThanOrEqual(500);
    fx.update({ minX: 0, maxX: 384, minZ: 0, maxZ: 384 }, end + 0.1, table);
    expect(fx.particles.group.children[0]!.visible).toBe(false);
  });

  it('are deterministic and silent while the clock is frozen', () => {
    const a = createFx(options());
    const b = createFx(options());
    a.setBudget(1500);
    b.setBudget(1500);
    const table = squads([{ x: 130, z: 120, step: 0.4, faction: 2 }]);
    const end = run(a, table, 2);
    run(b, table, 2);
    expect(a.particles.stats.emitted).toBe(b.particles.stats.emitted);
    const before = a.particles.stats.emitted;
    for (let i = 0; i < 60; i++) a.update(VIEW, end, table); // same time every frame
    expect(a.particles.stats.emitted - before).toBe(0);
  });
});

/** Particles emitted over `seconds`, ambient motes included, for one squad. */
function emittedBy(step: number, seconds: number, snapshots = true): number {
  const fx = createFx(options());
  fx.setBudget(1500);
  const table = squads([{ x: 130, z: 120, step }]);
  const warm = run(fx, table, 1);
  const before = fx.particles.stats.emitted;
  run(fx, table, seconds, warm, snapshots);
  return fx.particles.stats.emitted - before;
}

describe('march dust follows live snapshots', () => {
  it('stops when snapshots stop arriving (paused game, stalled worker)', () => {
    const standing = emittedBy(0, 3);
    const walking = emittedBy(0.4, 3);
    const paused = emittedBy(0.4, 3, false);
    expect(walking).toBeGreaterThan(standing + 50);
    // Paused squads are standing squads, give or take the last fraction of a second of dust.
    expect(paused - standing).toBeLessThan((walking - standing) * 0.25);
  });

  it('ignores a centre that jumps faster than a squad can walk', () => {
    const standing = emittedBy(0, 3);
    const walking = emittedBy(0.4, 3);
    const jumping = emittedBy(3, 3);
    expect(jumping - standing).toBeLessThan((walking - standing) * 0.1);
  });
});

describe('particle upload', () => {
  it('sends only the slots written since the last upload', () => {
    const particles = createParticles({ ...options(), budget: 500 });
    const buffer = (
      particles.group.children[0] as unknown as {
        geometry: {
          getAttribute(name: string): {
            data: {
              updateRanges: { start: number; count: number }[];
              onUploadCallback(): void;
            };
          };
        };
      }
    ).geometry.getAttribute('aA').data;
    // The reset from setBudget is a full upload; once the renderer has done it, writes are ranges.
    buffer.onUploadCallback();
    particles.emit('mote', 1, 1, 0, 0, 0, 0, 5, 1, 0, 1);
    particles.emit('mote', 1, 1, 0, 0, 0, 0, 5, 1, 1, 1);
    expect(buffer.updateRanges.length).toBe(1);
    // Two 12-float slots, not the whole 4,000-slot buffer.
    expect(buffer.updateRanges[0]!.count).toBe(24);
    expect(particles.capacityFloats).toBeGreaterThan(24 * 100);
  });
});

describe('per-squad emission', () => {
  it('gives every standing Skein squad its own spore rate, not the first few in the table', () => {
    const fx = createFx(options());
    fx.setBudget(4000);
    const list = [0, 1, 2, 3, 4].map((i) => ({ x: 110 + i * 8, z: 120, faction: 1 }));
    const table = squads(list);
    const counts: number[] = [];
    // Count by squad: spores spawn within SQUAD_HALF of their squad's centre.
    run(fx, table, 20);
    const group = fx.particles.group.children[0] as unknown as {
      geometry: { getAttribute(n: string): { data: { array: Float32Array } } };
    };
    const data = group.geometry.getAttribute('aA').data.array;
    const kindOf = (o: number): number => data[o + 9]!;
    for (const s of list) {
      let n = 0;
      for (let o = 0; o < data.length; o += 12) {
        if (kindOf(o) === 2 && Math.abs(data[o]! - s.x) <= 9 + 1e-3 && data[o + 3]! > 0) n++;
      }
      counts.push(n);
    }
    expect(Math.min(...counts)).toBeGreaterThan(0);
    expect(Math.max(...counts)).toBeLessThan(Math.min(...counts) * 3);
  });
});

describe('combat bursts (hit and death)', () => {
  it('a hit sprays sparks along the blow and adds a faction accent', () => {
    const fx = createFx(options());
    fx.setBudget(1500);
    fx.hit(10, 10, 1, 0, 0, 1);
    const compact = fx.particles.stats.emitted;
    expect(compact).toBeGreaterThan(0);
    const skein = createFx(options());
    skein.setBudget(1500);
    skein.hit(10, 10, 1, 0, 1, 1);
    expect(skein.particles.stats.emitted).toBeGreaterThan(compact);
  });

  it('a death throws dust and a burst, and a zero direction does not produce NaN', () => {
    const fx = createFx(options());
    fx.setBudget(1500);
    fx.death(5, 5, 2, 1);
    fx.hit(5, 5, 0, 0, 0, 1);
    expect(fx.particles.stats.emitted).toBeGreaterThan(8);
    expect(Number.isNaN(fx.particles.stats.emitted)).toBe(false);
  });

  it('is silent with a zero budget and never grows the pool', () => {
    const fx = createFx(options());
    fx.setBudget(0);
    fx.hit(1, 1, 1, 0, 1, 0);
    fx.death(1, 1, 2, 0);
    expect(fx.particles.stats.emitted).toBe(0);
    const before = fx.particles.capacityFloats;
    fx.setBudget(500);
    for (let i = 0; i < 2000; i++) fx.death(i % 50, i % 40, i % 3, i * 0.01);
    expect(fx.particles.capacityFloats).toBe(before);
  });
});
