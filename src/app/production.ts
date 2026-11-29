import type { ProductionCatalog, UiDelta } from '../sim/protocol';
import { StructureFlag, type SnapshotReader } from '../sim/snapshot';
import {
  selectedStructure,
  type ProductionOption,
  type StructureInfo,
} from '../ui/hud/productionState';

/**
 * The production panel's feed (M7): remembers where structures stand from each snapshot, answers
 * "which of my structures is at this ground point", and keeps the `selectedStructure` signal up
 * to date for the structure the player has selected. Everything the panel shows comes from the
 * snapshot's structure records, the UI delta's queue pairs and flux, and the catalog the worker
 * sends once in `ready`. Runs at 10 Hz; nothing here is per soldier.
 */

/**
 * A tap this far (CSS px) outside a structure's drawn footprint still picks it, so the touch
 * target is at least 2 x this (44 px) even for a small structure.
 */
export const PICK_MARGIN_PX = 22;
/** Projects a ground point to screen pixels, following the terrain height (height-aware). */
export type Project = (x: number, z: number, out: { x: number; y: number }) => void;
const MAX = 512;

export interface ProductionFeed {
  /** The match's catalog and each structure kind's footprint radius (metres), once the worker is ready. */
  setCatalog(catalog: ProductionCatalog | undefined, radii: readonly number[] | undefined): void;
  /** Call after each snapshot. */
  onSnapshot(reader: SnapshotReader, ui: UiDelta): void;
  /**
   * The local player's structure under a screen tap, or -1. Done in screen space against the
   * height-aware projection, so a structure is hit where it is drawn, body and roof included.
   */
  pick(px: number, py: number, project: Project): number;
  /** The selected structure id, or -1. */
  selected(): number;
  select(id: number): void;
  clear(): void;
}

export interface ProductionDeps {
  readonly localPlayer: () => number;
}

/** Builds the panel's view of one structure; pure so it can be tested without a snapshot. */
export function buildStructureInfo(
  catalog: ProductionCatalog,
  rec: {
    readonly id: number;
    readonly kind: number;
    readonly flags: number;
    readonly hp: number;
    readonly build: number;
  },
  queued: number,
  flux: number,
  /** Command points still free under the player's cap; unlimited when omitted. */
  cpRoom: number = Infinity,
): StructureInfo | null {
  const def = catalog.structures[rec.kind];
  if (!def) return null;
  const complete = (rec.flags & StructureFlag.Complete) !== 0;
  const options: ProductionOption[] = [];
  for (const unitType of def.trains) {
    const u = catalog.units[unitType];
    if (!u) continue;
    options.push({
      unitType,
      name: u.name,
      cost: u.cost,
      cp: u.cp,
      available: flux >= u.cost && u.cp <= cpRoom,
    });
  }
  return {
    id: rec.id,
    name: def.name,
    complete,
    build: rec.build,
    hp: rec.hp,
    linked: (rec.flags & StructureFlag.Linked) !== 0,
    producing: (rec.flags & StructureFlag.Producing) !== 0,
    queued,
    options,
  };
}

export function createProductionFeed(deps: ProductionDeps): ProductionFeed {
  let catalog: ProductionCatalog | undefined;
  let radii: readonly number[] = [];
  let count = 0;
  const ids = new Int32Array(MAX);
  const kinds = new Int32Array(MAX);
  const owners = new Int32Array(MAX);
  const flags = new Int32Array(MAX);
  const hps = new Int32Array(MAX);
  const builds = new Int32Array(MAX);
  const xs = new Float32Array(MAX);
  const zs = new Float32Array(MAX);
  const a = { x: 0, y: 0 };
  const b = { x: 0, y: 0 };
  let chosen = -1;
  let lastKey = '';

  function publish(info: StructureInfo | null): void {
    const key = info === null ? '' : JSON.stringify(info);
    if (key === lastKey) return;
    lastKey = key;
    selectedStructure.value = info;
  }

  return {
    setCatalog(c, r) {
      catalog = c;
      radii = r ?? [];
    },
    onSnapshot(reader, ui) {
      count = Math.min(reader.structureCount, MAX);
      for (let i = 0; i < count; i++) {
        ids[i] = reader.structId(i);
        kinds[i] = reader.structKind(i);
        owners[i] = reader.structOwner(i);
        flags[i] = reader.structFlags(i);
        hps[i] = reader.structHp(i);
        builds[i] = reader.structBuild(i);
        xs[i] = reader.structX(i);
        zs[i] = reader.structZ(i);
      }
      if (chosen < 0 || !catalog) return publish(null);
      const me = deps.localPlayer();
      for (let i = 0; i < count; i++) {
        if (ids[i] !== chosen) continue;
        if (owners[i] !== me) break; // changed hands: fall through to clear
        let queued = 0;
        for (let q = 0; q + 1 < ui.structureQueue.length; q += 2) {
          if (ui.structureQueue[q] === chosen) queued = ui.structureQueue[q + 1] as number;
        }
        return publish(
          buildStructureInfo(
            catalog,
            {
              id: chosen,
              kind: kinds[i] as number,
              flags: flags[i] as number,
              hp: hps[i] as number,
              build: builds[i] as number,
            },
            queued,
            ui.flux[me] ?? 0,
            (ui.cpCap[me] ?? Infinity) - (ui.cpUsed[me] ?? 0),
          ),
        );
      }
      chosen = -1; // destroyed or taken
      publish(null);
    },
    pick(px, py, project) {
      const me = deps.localPlayer();
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < count; i++) {
        if (owners[i] !== me) continue;
        const x = xs[i] as number;
        const z = zs[i] as number;
        const r = radii[kinds[i] as number] ?? 0;
        project(x, z, a);
        project(x + r, z, b);
        // The footprint's radius on screen; the body rises above the foot by about as much again.
        const rpx = Math.hypot(b.x - a.x, b.y - a.y) + PICK_MARGIN_PX;
        const rise = rpx;
        // Distance from the tap to the segment foot -> top of the body (screen y grows downward).
        const dx = px - a.x;
        const t = Math.max(0, Math.min(1, (a.y - py) / rise));
        const dy = py - (a.y - t * rise);
        const d = dx * dx + dy * dy;
        if (d <= rpx * rpx && d < bestD) {
          bestD = d;
          best = ids[i] as number;
        }
      }
      return best;
    },
    selected: () => chosen,
    select(id) {
      chosen = id;
    },
    clear() {
      chosen = -1;
      publish(null);
    },
  };
}
