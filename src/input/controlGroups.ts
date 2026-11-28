import type { Selection } from './selection';
import { MAX_SQUADS, type SquadTable } from './squadTable';

/**
 * Control groups 1 to 9 (docs/05 section 2): Ctrl+n assigns the selection, n recalls it, and
 * pressing n twice quickly also jumps the camera to the group. Groups hold squad ids; dead
 * squads and squads that changed hands are dropped on every snapshot.
 */

/** Two presses of the same number within this many milliseconds are a double tap. */
export const GROUP_DOUBLE_TAP_MS = 400;
export const GROUP_COUNT = 9;

export interface ControlGroups {
  /** Replaces group `n` (1 to 9) with the current selection. An empty selection clears it. */
  assign(n: number): void;
  /** Selects group `n`; a second press within the double-tap window jumps the camera instead. */
  press(n: number, now: number): void;
  /** Selects group `n` (additive adds to the selection). */
  recall(n: number, additive?: boolean): void;
  /** Moves the camera over group `n`. */
  jump(n: number): void;
  /** Squads in group `n`. */
  size(n: number): number;
  /** Bumps whenever a group changes, for the HUD. */
  readonly version: number;
  /** Drops dead squads and squads no longer owned by the local player. */
  onSnapshot(): void;
  clear(): void;
}

export function createControlGroups(
  selection: Selection,
  table: SquadTable,
  localPlayer: () => number,
  jumpTo: (x: number, z: number) => void,
): ControlGroups {
  const ids: number[][] = Array.from({ length: GROUP_COUNT + 1 }, () => []);
  let version = 0;
  let lastN = 0;
  let lastAt = -Infinity;

  const valid = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= GROUP_COUNT;
  const live = (id: number): boolean =>
    id >= 0 && id < MAX_SQUADS && table.has(id) && table.owner[id] === localPlayer();

  function recall(n: number, additive = false): void {
    if (!valid(n)) return;
    if (!additive) selection.clear();
    for (const id of ids[n] as number[]) if (live(id)) selection.add(id);
  }

  function jump(n: number): void {
    if (!valid(n)) return;
    let x = 0;
    let z = 0;
    let count = 0;
    for (const id of ids[n] as number[]) {
      if (!live(id)) continue;
      x += table.centreX(id);
      z += table.centreZ(id);
      count++;
    }
    if (count > 0) jumpTo(x / count, z / count);
  }

  return {
    assign(n) {
      if (!valid(n)) return;
      const g = ids[n] as number[];
      g.length = 0;
      for (let i = 0; i < selection.size; i++) g.push(selection.at(i));
      version++;
    },
    press(n, now) {
      if (!valid(n)) return;
      if (n === lastN && now - lastAt <= GROUP_DOUBLE_TAP_MS) {
        jump(n);
        lastN = 0;
        return;
      }
      lastN = n;
      lastAt = now;
      recall(n);
    },
    recall,
    jump,
    size: (n) => (valid(n) ? (ids[n] as number[]).filter(live).length : 0),
    get version() {
      return version;
    },
    onSnapshot() {
      for (let n = 1; n <= GROUP_COUNT; n++) {
        const g = ids[n] as number[];
        const kept = g.filter(live);
        if (kept.length !== g.length) {
          ids[n] = kept;
          version++;
        }
      }
    },
    clear() {
      for (const g of ids) g.length = 0;
      version++;
    },
  };
}
