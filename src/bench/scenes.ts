import { marchSoldiers } from '../sim/scenarios/march';
import type { GameCamera } from '../render/camera';
import { FACTIONS, type Faction } from '../render/units/recipes';
import { FLAG_FRESH, type SnapshotWriter } from '../sim/snapshot';
import type { SceneName, ZoomMode } from './params';

/**
 * Scripted bench scenes. They fill the same snapshot format the sim worker will produce
 * from M2 and are pure functions of the tick (no random numbers, no clock), so two runs of a
 * scene draw exactly the same thing. `clash` is visual only: soldiers walk, fight and fall by
 * script, with no targeting or damage rules.
 */
export interface BenchScene {
  readonly name: SceneName;
  /** Soldiers the scene actually writes (rounded down to whole squads). */
  readonly soldiers: number;
  /** True when the sim worker produces this scene's snapshots; `write` is then unused. */
  readonly live?: boolean;
  /** Writes snapshot number `tick` (10 Hz). */
  write(writer: SnapshotWriter, tick: number): void;
  /** Positions the camera for `elapsed` seconds into a run of `seconds`. */
  camera(elapsed: number, seconds: number, camera: GameCamera): void;
}

const SQUAD_SIZE = 100;
/** Roles per faction: a squad's type is its faction's base type plus its role. */
const ROLES = 4;
const TICK_SECONDS = 0.1;
const SPACING = 1.8;

// Clash layout: two armies in blocks of COLS squads across and as many rows as needed.
const COLS = 6;
const PITCH = 20; // metres between squad centres
const SPEED = 4; // metres per second
const MARGIN = 30; // metres between the map edge and the back rank
const SQUAD_WIDTH = 18; // a 10 by 10 grid at 1.8 m spacing
const CONTACT_GAP = 6; // metres between the two front squads' edges when they stop
/** Seconds after contact until the casualty rate stops growing. */
const FIGHT_RAMP = 30;
const MAX_CASUALTIES = 0.6;
/** The `pan` scene freezes the clash at this time, mid-fight. */
const FROZEN_AT = 20;

const SIN_PITCH = Math.sin((55 * Math.PI) / 180);
const FRAME_MARGIN = 16; // metres of ground around the fight when framing it

const WALK = 1;
const IDLE = 0;
const ATTACK = 2;
const DIE = 3;

/** Integer hash to [0, 1): deterministic, no state. */
function unit(uid: number): number {
  let h = Math.imul(uid + 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

interface Clash {
  write: BenchScene['write'];
  total: number;
  /** Ground metres across and along the field once the armies are in contact. */
  fieldWidth: number;
  fieldDepth: number;
}

function createClash(
  soldiers: number,
  mapSize: number,
  factions: readonly [Faction, Faction],
  frozenAt?: number,
): Clash {
  const base = [FACTIONS.indexOf(factions[0]) * ROLES, FACTIONS.indexOf(factions[1]) * ROLES];
  const perArmy = Math.floor(soldiers / (2 * SQUAD_SIZE));
  const rows = Math.max(1, Math.ceil(perArmy / COLS));
  // Centre-to-centre distance of the two front ranks at the start, and how far each army
  // walks before the front squads' edges are CONTACT_GAP apart.
  const separation = mapSize - 2 * MARGIN - PITCH - 2 * (COLS - 1) * PITCH;
  const travel = Math.max(0, (separation - (CONTACT_GAP + SQUAD_WIDTH)) / 2);
  const engageAt = travel / SPEED;
  // A run starts two seconds before contact, so the measured seconds are the fight (the
  // approach is what `march` covers) and both armies are on screen together.
  const startAt = Math.max(0, engageAt - 2);
  const write = (writer: SnapshotWriter, tick: number): void => {
    const t = frozenAt !== undefined ? frozenAt : startAt + tick * TICK_SECONDS;
    const advance = Math.min(SPEED * t, travel);
    const fightT = Math.max(0, t - engageAt);
    const casualties = Math.min(MAX_CASUALTIES, fightT / FIGHT_RAMP);
    writer.begin(tick);
    // Snapshots list soldiers in ascending unit type, so walk the types in order and take the
    // squads whose faction and role make that type.
    for (let type = 0; type < FACTIONS.length * ROLES; type++) {
      for (let g = 0; g < 2 * perArmy; g++) {
        const army = g < perArmy ? 0 : 1;
        if (base[army]! + (g % ROLES) !== type) continue;
        const a = army === 0 ? g : g - perArmy;
        const col = a % COLS; // 0 is the back rank
        const row = Math.floor(a / COLS);
        const fromFront = COLS - 1 - col;
        const cx =
          army === 0
            ? MARGIN + PITCH / 2 + col * PITCH + advance
            : mapSize - MARGIN - PITCH / 2 - col * PITCH - advance;
        const cz = mapSize / 2 + (row - (rows - 1) / 2) * PITCH;
        // Army 0 faces east (90 degrees), army 1 west; (cos, sin) are exact.
        const heading = army === 0 ? 16384 : 49152;
        const s = army === 0 ? 1 : -1;
        const exposure = fromFront === 0 ? 1 : fromFront === 1 ? 0.5 : 0.15;
        for (let k = 0; k < SQUAD_SIZE; k++) {
          const gx = ((k % 10) - 4.5) * SPACING;
          const gz = (Math.floor(k / 10) - 4.5) * SPACING;
          // Rotating the grid by +-90 degrees: x = -gz * s, z = gx * s.
          const x = cx - gz * s;
          const z = cz + gx * s;
          const uid = g * SQUAD_SIZE + k;
          let state = WALK;
          if (fightT > 0) state = fromFront <= 1 ? ATTACK : IDLE;
          if (fightT > 0 && unit(uid) < casualties * exposure) state = DIE;
          writer.addSoldier(
            x,
            z,
            heading,
            type,
            g,
            state,
            (k * 37) & 255,
            army,
            tick === 0 ? FLAG_FRESH : 0,
            uid,
          );
        }
      }
    }
    writer.finish();
  };
  return {
    write,
    total: 2 * perArmy * SQUAD_SIZE,
    fieldWidth: mapSize - 2 * MARGIN - 2 * travel,
    fieldDepth: rows * PITCH,
  };
}

/** Sweeps zoom from the whole map down to Close and back, panning along the front. */
function panCamera(mapSize: number, elapsed: number, seconds: number, camera: GameCamera): void {
  const p = seconds > 0 ? elapsed / seconds : 0;
  const stops = camera.zoomStops();
  const k = (1 - Math.cos(2 * Math.PI * p)) / 2; // 0 at the ends, 1 in the middle
  camera.setWidth(stops.Strategic + (stops.Close - stops.Strategic) * k);
  const mid = mapSize / 2;
  camera.panTo(mid + 60 * Math.sin(2 * Math.PI * p), mid + 90 * Math.sin(4 * Math.PI * p));
}

const STOPS: Partial<Record<ZoomMode, 'Close' | 'Battle' | 'Theatre' | 'Strategic'>> = {
  close: 'Close',
  battle: 'Battle',
  theatre: 'Theatre',
  strategic: 'Strategic',
};

export function createScene(
  name: SceneName,
  soldiers: number,
  mapSize: number,
  zoom: ZoomMode = 'fit',
  factions: readonly [Faction, Faction] = ['compact', 'compact'],
): BenchScene {
  if (name === 'march' || name === 'swarm') {
    return {
      name,
      soldiers: marchSoldiers(soldiers),
      live: true,
      write: () => {
        throw new Error(`${name} runs on the sim worker`);
      },
      camera: (_elapsed, _seconds, camera) => camera.setWidth(camera.zoomStops().Theatre),
    };
  }
  const clash = createClash(
    soldiers,
    mapSize,
    factions,
    name === 'pan' || name === 'vista' ? FROZEN_AT : undefined,
  );
  const { write, total } = clash;
  if (name === 'clash') {
    return {
      name,
      soldiers: total,
      write,
      camera: (_elapsed, _seconds, camera) => {
        // Frame the whole fight: wide enough for the field's width, and for its depth at
        // this screen's aspect ratio (the zoom clamps at the whole map).
        if (zoom === 'fit') {
          const aspect = camera.width / (camera.groundDepth * SIN_PITCH);
          camera.setWidth(
            Math.max(clash.fieldWidth, clash.fieldDepth * aspect * SIN_PITCH) + FRAME_MARGIN,
          );
        } else {
          camera.setWidth(camera.zoomStops()[STOPS[zoom] ?? 'Theatre']);
        }
        camera.panTo(mapSize / 2, mapSize / 2);
      },
    };
  }
  if (name === 'vista') {
    // The frozen mid-fight from a fixed camera: the scene `npm run shots` photographs.
    const stop = zoom === 'fit' ? 'Theatre' : (STOPS[zoom] ?? 'Theatre');
    return {
      name,
      soldiers: total,
      write,
      camera: (_elapsed, _seconds, camera) => {
        camera.setWidth(camera.zoomStops()[stop]);
        camera.panTo(mapSize / 2, mapSize / 2);
      },
    };
  }
  return {
    name,
    soldiers: total,
    write,
    camera: (elapsed, seconds, camera) => panCamera(mapSize, elapsed, seconds, camera),
  };
}
