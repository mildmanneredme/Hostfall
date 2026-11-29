import type { DataTexture } from 'three';
import type { Look } from '../look/look';
import { createParticles, type Particles } from './particles';

/**
 * Where squads are and how they are moving, per snapshot, written by the unit renderer (one
 * entry per squad that has soldiers; `count` entries are valid). Emitters read this, never
 * soldiers: dust is one emitter per squad, not per soldier (art doc 1.8).
 */
export interface SquadMotion {
  count: number;
  /** Bumped on every snapshot applied; a squad's step is only current while this keeps changing. */
  serial: number;
  /** Centre of the squad's bounds, metres. */
  readonly x: Float32Array;
  readonly z: Float32Array;
  /** Metres the centre moved since the previous snapshot. */
  readonly stepX: Float32Array;
  readonly stepZ: Float32Array;
  /** Faction index of the squad's first soldier: 0 Compact, 1 Skein, 2 Kilnborn. */
  readonly faction: Uint8Array;
  /** Owner (player slot) of the squad. */
  readonly owner: Uint8Array;
}

export interface FxView {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface FxOptions {
  readonly look: Look;
  readonly heightTexture: DataTexture;
  readonly samples: number;
  readonly cellSize: number;
}

export interface Fx {
  readonly particles: Particles;
  /** Live particle budget of a quality preset (art doc section 4: 500, 1,500, 4,000). */
  setBudget(budget: number): void;
  /**
   * Per frame, on the stage clock: spawns this frame's ambient motes and the squad emitters'
   * dust, spores and embers inside `view`, and hides the mesh when the view is too wide for
   * particles to read. Allocates nothing.
   */
  update(view: FxView, nowSeconds: number, squads: SquadMotion): void;
  /**
   * A blow landing at ground position (x, z): a short spray of sparks thrown back along
   * (dirX, dirZ) (the blow's direction, any length), plus a faction accent (Skein spores,
   * Kilnborn embers). `faction` is 0 Compact, 1 Skein, 2 Kilnborn (the defender's). `now` is
   * the stage clock. Allocates nothing; call it from combat events (M5-T5).
   */
  hit(x: number, z: number, dirX: number, dirZ: number, faction: number, now: number): void;
  /**
   * A soldier falling at (x, z): a puff of dust and a faction burst (Skein spores, Kilnborn
   * embers, Compact sparks). Allocates nothing.
   */
  death(x: number, z: number, faction: number, now: number): void;
}

/** Snapshots arrive at 10 Hz: a squad's step per snapshot is a tenth of its speed. */
const SNAPSHOT_SECONDS = 0.1;
/** A squad walking slower than this (m/s) raises no dust. */
const DUST_SPEED = 0.8;
/** Particles are invisible dots wider than this (view width, metres); the mesh is hidden. */
const MAX_VIEW_WIDTH = 220;
/** Ambient motes only where the view is small enough to see them drift. */
const MOTE_VIEW_WIDTH = 120;
/** Longest gap one update may cover; a pause or a seek does not emit a burst. */
const MAX_DT = 0.25;
/** After this long without a snapshot (paused game, stalled worker) squads count as standing. */
const STALE_SECONDS = 0.35;
/**
 * Faster than any squad's centre can walk (soldiers cap at 5.2 m/s): a centre that jumps
 * because soldiers died or a squad id was recycled is not a march.
 */
const MAX_CENTRE_SPEED = 8;

/** Combat bursts: particles per hit and per death, and how long they live (seconds). */
const HIT_SPARKS = 5;
const HIT_ACCENT = 2;
const HIT_LIFE = 0.55;
const DEATH_PUFFS = 4;
const DEATH_BURST = 4;
const DEATH_LIFE = 1.4;

const MOTE_LIFE = 6;
const DUST_LIFE = 2.4;
const SPORE_LIFE = 4;
const EMBER_LIFE = 2.2;

/** Share of the budget each family may hold in steady state. */
const SHARE = { mote: 0.2, dust: 0.45, spore: 0.15, ember: 0.2 } as const;
/** Per-squad emission caps (particles per second) so one squad cannot take the whole budget. */
const MAX_SQUAD_RATE = { dust: 26, spore: 6, ember: 8 } as const;
/** Half extent of a squad's footprint, metres (a 10 by 10 grid at 1.8 m spacing). */
const SQUAD_HALF = 9;

/** Deterministic hash to [0, 1) from a counter (no Math.random: shots and tests repeat). */
function hash01(n: number): number {
  let h = Math.imul(n + 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function createFx(options: FxOptions): Fx {
  const particles = createParticles(options);
  let budget = 0;
  let lastTime = Number.NaN;
  let lastSerial = -1;
  let serialAt = 0;
  let counter = 0;
  // Fractional particles carried between frames, so low rates still emit at the right pace.
  const carry = new Float64Array(4);

  // The same, per squad and family (dust, spores, embers), so every squad gets its own rate
  // instead of the first few squads in the table drawing all the whole particles.
  let squadCarry = new Float64Array(0);

  const rand = (): number => hash01(counter++);

  /** Adds `wanted` (fractional) to a family's carry and returns how many whole particles are due. */
  function take(family: number, wanted: number): number {
    const total = carry[family]! + wanted;
    const whole = Math.floor(total);
    carry[family] = total - whole;
    return whole;
  }

  function takeFor(squad: number, family: number, wanted: number): number {
    const i = squad * 4 + family;
    const total = squadCarry[i]! + wanted;
    const whole = Math.floor(total);
    squadCarry[i] = total - whole;
    return whole;
  }

  return {
    particles,
    setBudget(next) {
      budget = next;
      particles.setBudget(next);
    },
    update(view, now, squads) {
      particles.setTime(now);
      const width = view.maxX - view.minX;
      particles.setActive(width <= MAX_VIEW_WIDTH && budget > 0);
      const dt = Number.isFinite(lastTime) ? Math.min(MAX_DT, Math.max(0, now - lastTime)) : 0;
      lastTime = now;
      if (squads.serial !== lastSerial) {
        lastSerial = squads.serial;
        serialAt = now;
      }
      const fresh = now - serialAt <= STALE_SECONDS;
      if (dt === 0 || budget === 0 || width > MAX_VIEW_WIDTH) return;

      // The table is allocated once at capacity, so this grows the carry once, not per frame.
      if (squadCarry.length < squads.x.length * 4)
        squadCarry = new Float64Array(squads.x.length * 4);

      // Squads on screen, by what they emit.
      let moving = 0;
      let skein = 0;
      let kiln = 0;
      const padX = SQUAD_HALF;
      for (let k = 0; k < squads.count; k++) {
        const x = squads.x[k]!;
        const z = squads.z[k]!;
        if (x < view.minX - padX || x > view.maxX + padX) continue;
        if (z < view.minZ - padX || z > view.maxZ + padX) continue;
        const speed = Math.hypot(squads.stepX[k]!, squads.stepZ[k]!) / SNAPSHOT_SECONDS;
        if (fresh && speed > DUST_SPEED && speed < MAX_CENTRE_SPEED) moving++;
        const f = squads.faction[k]!;
        if (f === 1) skein++;
        else if (f === 2) kiln++;
      }

      const dustRate =
        moving > 0 ? Math.min(MAX_SQUAD_RATE.dust, (SHARE.dust * budget) / DUST_LIFE / moving) : 0;
      const sporeRate =
        skein > 0 ? Math.min(MAX_SQUAD_RATE.spore, (SHARE.spore * budget) / SPORE_LIFE / skein) : 0;
      const emberRate =
        kiln > 0 ? Math.min(MAX_SQUAD_RATE.ember, (SHARE.ember * budget) / EMBER_LIFE / kiln) : 0;

      for (let k = 0; k < squads.count; k++) {
        const x = squads.x[k]!;
        const z = squads.z[k]!;
        if (x < view.minX - padX || x > view.maxX + padX) continue;
        if (z < view.minZ - padX || z > view.maxZ + padX) continue;
        const sx = squads.stepX[k]! / SNAPSHOT_SECONDS;
        const sz = squads.stepZ[k]! / SNAPSHOT_SECONDS;
        const speed = Math.hypot(sx, sz);
        const f = squads.faction[k]!;

        if (fresh && speed > DUST_SPEED && speed < MAX_CENTRE_SPEED) {
          const nx = sx / speed;
          const nz = sz / speed;
          for (let n = takeFor(k, 1, dustRate * dt); n > 0; n--) {
            // Kicked up behind the squad's trailing half, drifting back and up.
            const back = SQUAD_HALF * (0.2 + 0.9 * rand());
            const side = (rand() - 0.5) * 2 * SQUAD_HALF;
            const px = x - nx * back - nz * side;
            const pz = z - nz * back + nx * side;
            particles.emit(
              'dust',
              px,
              pz,
              0.15,
              -nx * 0.5 + (rand() - 0.5) * 0.4,
              0.35 + rand() * 0.5,
              -nz * 0.5 + (rand() - 0.5) * 0.4,
              DUST_LIFE * (0.7 + 0.6 * rand()),
              1.2 + rand() * 1.2,
              rand(),
              now,
            );
          }
        }
        if (f === 1) {
          for (let n = takeFor(k, 2, sporeRate * dt); n > 0; n--) {
            particles.emit(
              'spore',
              x + (rand() - 0.5) * 2 * SQUAD_HALF,
              z + (rand() - 0.5) * 2 * SQUAD_HALF,
              0.4 + rand() * 0.6,
              (rand() - 0.5) * 0.3,
              0.25 + rand() * 0.35,
              (rand() - 0.5) * 0.3,
              SPORE_LIFE * (0.7 + 0.6 * rand()),
              0.3 + rand() * 0.25,
              rand(),
              now,
            );
          }
        } else if (f === 2) {
          for (let n = takeFor(k, 3, emberRate * dt); n > 0; n--) {
            particles.emit(
              'ember',
              x + (rand() - 0.5) * 2 * SQUAD_HALF,
              z + (rand() - 0.5) * 2 * SQUAD_HALF,
              1.2 + rand() * 1.2,
              (rand() - 0.5) * 0.5,
              0.5 + rand() * 0.8,
              (rand() - 0.5) * 0.5,
              EMBER_LIFE * (0.6 + 0.8 * rand()),
              0.22 + rand() * 0.16,
              rand(),
              now,
            );
          }
        }
      }

      // Motes: sunlit pollen drifting through the view.
      if (width <= MOTE_VIEW_WIDTH) {
        const rate = (SHARE.mote * budget) / MOTE_LIFE;
        for (let n = take(0, rate * dt); n > 0; n--) {
          particles.emit(
            'mote',
            view.minX + rand() * width,
            view.minZ + rand() * (view.maxZ - view.minZ),
            0.6 + rand() * 2.4,
            0.25 + rand() * 0.2,
            (rand() - 0.5) * 0.1,
            (rand() - 0.5) * 0.2,
            MOTE_LIFE * (0.7 + 0.6 * rand()),
            0.12 + rand() * 0.1,
            rand(),
            now,
          );
        }
      }
    },
    hit(x, z, dirX, dirZ, faction, now) {
      if (budget === 0) return;
      const len = Math.hypot(dirX, dirZ);
      const nx = len > 1e-6 ? dirX / len : 0;
      const nz = len > 1e-6 ? dirZ / len : 1;
      for (let n = 0; n < HIT_SPARKS; n++) {
        // A fan thrown along the blow, up and out, falling under the shader's gravity.
        const spread = (rand() - 0.5) * 1.6;
        const speed = 2.2 + rand() * 2.6;
        particles.emit(
          'spark',
          x + (rand() - 0.5) * 0.3,
          z + (rand() - 0.5) * 0.3,
          0.9 + rand() * 0.5,
          (nx - nz * spread) * speed,
          1.6 + rand() * 1.8,
          (nz + nx * spread) * speed,
          HIT_LIFE * (0.7 + 0.6 * rand()),
          0.09 + rand() * 0.06,
          rand(),
          now,
        );
      }
      if (faction === 1 || faction === 2) {
        for (let n = 0; n < HIT_ACCENT; n++) {
          particles.emit(
            faction === 1 ? 'spore' : 'ember',
            x + (rand() - 0.5) * 0.6,
            z + (rand() - 0.5) * 0.6,
            1 + rand() * 0.6,
            (rand() - 0.5) * 1.2,
            0.6 + rand() * 0.8,
            (rand() - 0.5) * 1.2,
            faction === 1 ? 1.6 : 1.2,
            faction === 1 ? 0.22 : 0.16,
            rand(),
            now,
          );
        }
      }
    },
    death(x, z, faction, now) {
      if (budget === 0) return;
      for (let n = 0; n < DEATH_PUFFS; n++) {
        particles.emit(
          'puff',
          x + (rand() - 0.5) * 0.8,
          z + (rand() - 0.5) * 0.8,
          0.2 + rand() * 0.4,
          (rand() - 0.5) * 1.1,
          0.3 + rand() * 0.5,
          (rand() - 0.5) * 1.1,
          DEATH_LIFE * (0.7 + 0.6 * rand()),
          0.32 + rand() * 0.28,
          rand(),
          now,
        );
      }
      const kind = faction === 1 ? 'spore' : faction === 2 ? 'ember' : 'spark';
      for (let n = 0; n < DEATH_BURST; n++) {
        particles.emit(
          kind,
          x + (rand() - 0.5) * 0.6,
          z + (rand() - 0.5) * 0.6,
          0.8 + rand() * 0.8,
          (rand() - 0.5) * 2.4,
          0.8 + rand() * 1.4,
          (rand() - 0.5) * 2.4,
          kind === 'spore' ? 2.4 : kind === 'ember' ? 1.8 : 0.7,
          kind === 'spark' ? 0.1 : 0.2,
          rand(),
          now,
        );
      }
    },
  };
}

/** Preallocated squad table for the unit renderer to fill. */
export function createSquadMotion(capacity: number): SquadMotion {
  return {
    count: 0,
    serial: 0,
    x: new Float32Array(capacity),
    z: new Float32Array(capacity),
    stepX: new Float32Array(capacity),
    stepZ: new Float32Array(capacity),
    faction: new Uint8Array(capacity),
    owner: new Uint8Array(capacity),
  };
}
