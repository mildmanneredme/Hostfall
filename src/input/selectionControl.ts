import { CHOOSER_PX, type Picker } from './picking';
import type { Selection } from './selection';
import type { SquadTable } from './squadTable';
import type { HitKind, Intent, Point, PointerKind } from './types';

/**
 * Selection controller: turns selection intents into changes to the selection, using the picker.
 * Orders are not its business (M4-T4); it only answers `hit` and `hasSelection` for the mapper.
 *
 * A touch tap that lands on two or more squads close together opens the overlap chooser instead
 * of guessing: `chooser()` holds the candidates until one is picked or it is dismissed.
 */

export interface ChooserEntry {
  readonly id: number;
  /** Screen position of the squad centre, px. */
  readonly x: number;
  readonly y: number;
  readonly unitType: number;
  readonly count: number;
}

export interface SelectionControl {
  handle(intent: Intent): void;
  hit(p: Point): HitKind;
  hasSelection(): boolean;
  setInputKind(kind: PointerKind): void;
  /** Call after each snapshot: forgets squads that died or changed hands. */
  onSnapshot(): void;
  /** The open chooser, or null. */
  chooser(): readonly ChooserEntry[] | null;
  /** Picks one chooser entry (additive keeps the rest of the selection) and closes it. */
  chooseFromChooser(id: number, additive: boolean): void;
  dismissChooser(): void;
  /** Called whenever the chooser opens or closes. */
  onChooser(listener: (entries: readonly ChooserEntry[] | null) => void): void;
  clear(): void;
}

export function createSelectionControl(
  table: SquadTable,
  picker: Picker,
  selection: Selection,
  localPlayer: () => number,
  /** Squads visible on screen, for "select all of this type on screen". */
  onScreen: (id: number) => boolean,
): SelectionControl {
  let kind: PointerKind = 'mouse';
  let open: ChooserEntry[] | null = null;
  let listener: ((e: readonly ChooserEntry[] | null) => void) | undefined;
  const scratch: number[] = [];

  const setChooser = (entries: ChooserEntry[] | null): void => {
    open = entries;
    listener?.(entries);
  };

  const own = (id: number): boolean => id >= 0 && table.owner[id] === localPlayer();

  function selectAt(p: Point, additive: boolean): void {
    setChooser(null);
    // Own squads only: in melee an enemy centre nearer the pointer must not hide the squad.
    const id = picker.pick(p.x, p.y, kind, true);
    if (!own(id)) {
      // Enemies and empty ground are not selectable: a plain click clears.
      if (!additive) selection.clear();
      return;
    }
    if (kind === 'touch' && picker.candidateCount >= 2) {
      const a = picker.candidates[0]!;
      const b = picker.candidates[1]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < CHOOSER_PX) {
        const entries: ChooserEntry[] = [];
        for (let i = 0; i < picker.candidateCount; i++) {
          const c = picker.candidates[i]!;
          if (!own(c.id)) continue;
          entries.push({
            id: c.id,
            x: c.x,
            y: c.y,
            unitType: table.unitType[c.id] ?? 0,
            count: table.count[c.id] ?? 0,
          });
        }
        if (entries.length >= 2) {
          setChooser(entries);
          return;
        }
      }
    }
    if (additive) selection.toggle(id);
    else selection.only(id);
  }

  function apply(ids: number[], additive: boolean): void {
    if (!additive) selection.clear();
    for (const id of ids) selection.add(id);
  }

  function handle(intent: Intent): void {
    switch (intent.type) {
      case 'selectAt':
        selectAt(intent.point, intent.additive);
        return;
      case 'selectArea':
        setChooser(null);
        scratch.length = 0;
        picker.inShape(intent.shape, scratch);
        apply(scratch, intent.additive);
        return;
      case 'selectSimilar': {
        setChooser(null);
        const id = picker.pick(intent.point.x, intent.point.y, kind, true);
        if (!own(id)) return;
        const type = table.unitType[id];
        scratch.length = 0;
        for (let k = 0; k < table.present; k++) {
          const s = table.active[k]!;
          if (own(s) && table.unitType[s] === type && (s === id || onScreen(s))) scratch.push(s);
        }
        apply(scratch, false);
        return;
      }
      default:
        return;
    }
  }

  return {
    handle,
    hit: (p) => picker.hitKind(p.x, p.y, kind),
    hasSelection: () => selection.size > 0,
    setInputKind(k) {
      kind = k;
    },
    onSnapshot() {
      selection.retain((id) => table.has(id) && table.owner[id] === localPlayer());
      if (open !== null) {
        const still = open.filter((e) => table.has(e.id));
        if (still.length < 2) setChooser(null);
      }
    },
    chooser: () => open,
    chooseFromChooser(id, additive) {
      setChooser(null);
      if (!own(id)) return;
      if (additive) selection.toggle(id);
      else selection.only(id);
    },
    dismissChooser() {
      if (open !== null) setChooser(null);
    },
    onChooser(l) {
      listener = l;
    },
    clear() {
      selection.clear();
      setChooser(null);
    },
  };
}
