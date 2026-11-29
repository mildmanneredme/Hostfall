import type { SquadTable } from '../input';
import { MAX_SQUADS } from '../input/squadTable';
import { minimapColours } from '../render/teamPalette';
import { minimapCanvas, selectedSquadInfo, type AbilityName, type SquadInfo } from '../ui';

/** The input handlers the feed needs, so it does not depend on the camera module. */
export interface HudFeedDeps {
  readonly table: SquadTable;
  readonly selection: { readonly size: number; at(i: number): number; readonly version: number };
  readonly mapWidthM: number;
  readonly mapDepthM: number;
  /** The local player: drawn in the friendly colour. */
  readonly localPlayer: () => number;
  /** The ground rectangle the camera shows: centre and size in metres. */
  readonly view: () => { x: number; z: number; w: number; d: number };
  /** What ability slots 0 and 1 hold for a squad's unit type (for the ability bar); none when unknown. */
  readonly abilities?: (squad: number) => readonly (AbilityName | null)[];
  /** Moves the camera to a ground point (a camera-jump Intent). */
  readonly jump: (x: number, z: number) => void;
}

const FRIEND = '#4fd1c5';
const FOE = '#e8574f';
const OTHER = '#d9b84a';

/**
 * Feeds the art track's HUD panels from the snapshot-side squad table: the selected-squad info
 * and the minimap. Runs once per snapshot (10 Hz), so a few small arrays for the panel are fine;
 * nothing here is per soldier.
 */
export function createHudFeed(deps: HudFeedDeps): {
  onSnapshot(): void;
  onFrame(): void;
  /** Draws the minimap again (its colours changed). */
  redrawMinimap(): void;
} {
  // Squad health is not in the snapshot yet, so strength (live over the largest seen) stands in.
  const peak = new Uint16Array(MAX_SQUADS);
  let wired: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let lastKey = '';

  const wire = (canvas: HTMLCanvasElement): void => {
    wired = canvas;
    ctx = canvas.getContext('2d');
    canvas.style.pointerEvents = 'auto';
    canvas.style.touchAction = 'none';
    const to = (e: PointerEvent): void => {
      const r = canvas.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const fz = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      deps.jump(fx * deps.mapWidthM, fz * deps.mapDepthM);
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      to(e);
      e.stopPropagation();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (canvas.hasPointerCapture(e.pointerId)) to(e);
    });
  };

  const updateInfo = (): void => {
    const t = deps.table;
    // A squad id is reused after a squad is destroyed: forget the peak of absent ids.
    for (let id = 0; id < MAX_SQUADS; id++) if (peak[id] !== 0 && !t.has(id)) peak[id] = 0;
    for (let i = 0; i < t.present; i++) {
      const id = t.active[i] as number;
      if ((t.count[id] as number) > (peak[id] as number)) peak[id] = t.count[id] as number;
    }
    const n = deps.selection.size;
    let key = '';
    const next: SquadInfo[] = [];
    for (let i = 0; i < n; i++) {
      const id = deps.selection.at(i);
      if (!t.has(id)) continue;
      const count = t.count[id] as number;
      const max = Math.max(count, peak[id] as number);
      next.push({
        id,
        name: `Squad ${id}`,
        count,
        maxCount: max,
        health: max > 0 ? count / max : 0,
        morale: null,
        ...(deps.abilities ? { abilities: deps.abilities(id) } : {}),
      });
      key += `${id}:${count}/${max},`;
    }
    if (key !== lastKey) {
      lastKey = key;
      selectedSquadInfo.value = next;
    }
  };

  const drawMinimap = (): void => {
    const canvas = minimapCanvas.peek();
    if (canvas === null) return;
    if (canvas !== wired) wire(canvas);
    if (ctx === null) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    // The drawn size, which the interface-size zoom changes (clientWidth stays in unzoomed units).
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const sx = w / deps.mapWidthM;
    const sz = h / deps.mapDepthM;
    const c = ctx;
    c.fillStyle = '#1b2420';
    c.fillRect(0, 0, w, h);
    const t = deps.table;
    const dot = Math.max(2, Math.round(2.5 * dpr));
    const colours = minimapColours(deps.localPlayer(), { friend: FRIEND, foe: FOE });
    for (let i = 0; i < t.present; i++) {
      const id = t.active[i] as number;
      c.fillStyle =
        t.owner[id] === deps.localPlayer()
          ? colours.friend
          : (t.owner[id] as number) < 8
            ? colours.foe
            : OTHER;
      c.fillRect(t.centreX(id) * sx - dot / 2, t.centreZ(id) * sz - dot / 2, dot, dot);
    }
    const v = deps.view();
    c.strokeStyle = '#f2e9c9';
    c.lineWidth = Math.max(1, dpr);
    c.strokeRect((v.x - v.w / 2) * sx, (v.z - v.d / 2) * sz, v.w * sx, v.d * sz);
  };

  // While the sim is paused no snapshots arrive, so selection and camera changes are picked up
  // here, once per frame, from the cached squad table.
  let seenSelection = -1;
  let seenX = Number.NaN;
  let seenZ = Number.NaN;
  let seenW = Number.NaN;
  return {
    redrawMinimap: drawMinimap,
    onSnapshot(): void {
      seenSelection = deps.selection.version;
      updateInfo();
      drawMinimap();
    },
    onFrame(): void {
      const v = deps.view();
      const moved =
        Math.round(v.x) !== seenX || Math.round(v.z) !== seenZ || Math.round(v.w) !== seenW;
      const selectionChanged = deps.selection.version !== seenSelection;
      if (selectionChanged) {
        seenSelection = deps.selection.version;
        updateInfo();
      }
      if (selectionChanged || moved) {
        seenX = Math.round(v.x);
        seenZ = Math.round(v.z);
        seenW = Math.round(v.w);
        drawMinimap();
      }
    },
  };
}
