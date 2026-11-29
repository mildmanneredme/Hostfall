/**
 * Desktop bindings (docs/05 section 2): every key action is data in this one table and can be
 * remapped. A binding is a chord string such as `KeyA`, `Shift+Digit1` or `Ctrl+Digit1`, built
 * from `KeyboardEvent.code` (so it does not depend on the keyboard layout) and the modifiers
 * Ctrl, Alt and Shift, which must match exactly. Meta counts as Ctrl so Cmd works on a Mac.
 *
 * Q and E use the selected squads' first and second ability (Brace, Volley, Deploy).
 *
 * Choices where the doc's table collides with itself (recorded in docs/decisions.md):
 * W, A and S are camera pan keys and also row-hotkeys, so stances use Z X C V, formations
 * Shift+1..5, and attack-move keeps A but only while something is selected (the key pans left
 * the rest of the time).
 */

export const PAN_ACTIONS = ['panLeft', 'panRight', 'panUp', 'panDown'] as const;

/** Control groups 1 to 9. */
export const GROUP_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export type ActionId =
  | (typeof PAN_ACTIONS)[number]
  | 'zoomIn'
  | 'zoomOut'
  | 'attackMove'
  | 'hold'
  | 'ability1'
  | 'ability2'
  | 'deselect'
  | 'pause'
  | 'jumpToAlert'
  | 'stanceAggressive'
  | 'stanceHold'
  | 'stanceSkirmish'
  | 'stancePassive'
  | 'formationLine'
  | 'formationColumn'
  | 'formationWedge'
  | 'formationBlob'
  | 'formationRing'
  | `groupAssign${(typeof GROUP_NUMBERS)[number]}`
  | `groupRecall${(typeof GROUP_NUMBERS)[number]}`;

export type BindingTable = Record<ActionId, readonly string[]>;

const groupDefaults = (): Partial<BindingTable> => {
  const t: Record<string, readonly string[]> = {};
  for (const n of GROUP_NUMBERS) {
    t[`groupAssign${n}`] = [`Ctrl+Digit${n}`];
    t[`groupRecall${n}`] = [`Digit${n}`];
  }
  return t as Partial<BindingTable>;
};

export const DEFAULT_BINDINGS: BindingTable = {
  panLeft: ['KeyA', 'ArrowLeft'],
  panRight: ['KeyD', 'ArrowRight'],
  panUp: ['KeyW', 'ArrowUp'],
  panDown: ['KeyS', 'ArrowDown'],
  zoomIn: ['Equal', 'Shift+Equal', 'NumpadAdd', 'PageUp'],
  zoomOut: ['Minus', 'NumpadSubtract', 'PageDown'],
  attackMove: ['KeyA'],
  hold: ['KeyH'],
  ability1: ['KeyQ'],
  ability2: ['KeyE'],
  deselect: [],
  pause: ['Escape'],
  jumpToAlert: ['Space'],
  stanceAggressive: ['KeyZ'],
  stanceHold: ['KeyX'],
  stanceSkirmish: ['KeyC'],
  stancePassive: ['KeyV'],
  formationLine: ['Shift+Digit1'],
  formationColumn: ['Shift+Digit2'],
  formationWedge: ['Shift+Digit3'],
  formationBlob: ['Shift+Digit4'],
  formationRing: ['Shift+Digit5'],
  ...groupDefaults(),
} as BindingTable;

/** Actions that only apply while a squad is selected; they win a key shared with others then. */
export const NEEDS_SELECTION: ReadonlySet<ActionId> = new Set<ActionId>([
  'attackMove',
  'hold',
  'ability1',
  'ability2',
  'stanceAggressive',
  'stanceHold',
  'stanceSkirmish',
  'stancePassive',
  'formationLine',
  'formationColumn',
  'formationWedge',
  'formationBlob',
  'formationRing',
]);

/** The parts of a keyboard event a chord looks at. */
export interface KeyLike {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

/** Canonical chord string of an event: modifiers in the order Ctrl, Alt, Shift, then the code. */
export function chordOf(e: KeyLike): string {
  let s = '';
  if (e.ctrlKey || e.metaKey) s += 'Ctrl+';
  if (e.altKey) s += 'Alt+';
  if (e.shiftKey) s += 'Shift+';
  return s + e.code;
}

/** Normalises a chord string to the canonical modifier order, or null when it is not valid. */
export function normaliseChord(chord: string): string | null {
  const parts = chord.split('+');
  const code = parts.pop();
  if (code === undefined || code === '' || !/^[A-Za-z0-9]+$/.test(code)) return null;
  const mods = new Set(parts);
  for (const m of mods) if (m !== 'Ctrl' && m !== 'Alt' && m !== 'Shift') return null;
  if (mods.size !== parts.length) return null;
  return (
    (mods.has('Ctrl') ? 'Ctrl+' : '') +
    (mods.has('Alt') ? 'Alt+' : '') +
    (mods.has('Shift') ? 'Shift+' : '') +
    code
  );
}

/** The key code of a chord (its last part), ignoring modifiers. */
export function codeOfChord(chord: string): string {
  return chord.slice(chord.lastIndexOf('+') + 1);
}

export type BindingOverrides = Partial<Record<ActionId, readonly string[]>>;

export interface Bindings {
  /** Chords bound to `action`. */
  chords(action: ActionId): readonly string[];
  /** Key codes (modifiers dropped) bound to `action`, for held-key actions such as panning. */
  codes(action: ActionId): readonly string[];
  /**
   * The actions an event triggers. A key shared between an action that needs a selection and
   * others goes to the selection action while something is selected, and to the others when not.
   */
  resolve(e: KeyLike, hasSelection: boolean): ActionId[];
  /**
   * Binds `action` to exactly `chords`. A chord already used by another action is taken from it;
   * the actions that lost one are returned. Invalid chords are ignored.
   */
  rebind(action: ActionId, chords: readonly string[]): ActionId[];
  reset(): void;
  /** Only what differs from the defaults, for storage. */
  overrides(): BindingOverrides;
  /** Applies stored overrides over the defaults; unknown actions and bad chords are skipped. */
  load(overrides: unknown): void;
}

export function createBindings(defaults: BindingTable = DEFAULT_BINDINGS): Bindings {
  const actions = Object.keys(defaults) as ActionId[];
  let table: Record<ActionId, string[]> = clone(defaults);

  function clone(t: BindingTable): Record<ActionId, string[]> {
    const out = {} as Record<ActionId, string[]>;
    for (const a of actions) out[a] = [...(t[a] ?? [])];
    return out;
  }

  const api: Bindings = {
    chords: (a) => table[a] ?? [],
    codes: (a) => (table[a] ?? []).map(codeOfChord),
    resolve(e, hasSelection) {
      const chord = chordOf(e);
      const hits = actions.filter((a) => table[a].includes(chord));
      const wanted = hasSelection && hits.some((a) => NEEDS_SELECTION.has(a));
      return hits.filter((a) => (wanted ? NEEDS_SELECTION.has(a) : !NEEDS_SELECTION.has(a)));
    },
    rebind(action, chords) {
      if (!(action in table)) return [];
      const next: string[] = [];
      for (const c of chords) {
        const n = normaliseChord(c);
        if (n !== null && !next.includes(n)) next.push(n);
      }
      const lost: ActionId[] = [];
      for (const a of actions) {
        if (a === action) continue;
        const kept = table[a].filter((c) => !next.includes(c));
        if (kept.length !== table[a].length) {
          table[a] = kept;
          lost.push(a);
        }
      }
      table[action] = next;
      return lost;
    },
    reset() {
      table = clone(defaults);
    },
    overrides() {
      const out: BindingOverrides = {};
      for (const a of actions) {
        const d = defaults[a] ?? [];
        if (d.length !== table[a].length || d.some((c, i) => c !== table[a][i]))
          out[a] = [...table[a]];
      }
      return out;
    },
    load(overrides) {
      if (typeof overrides !== 'object' || overrides === null) return;
      for (const [a, v] of Object.entries(overrides as Record<string, unknown>)) {
        if (!(a in table) || !Array.isArray(v)) continue;
        api.rebind(
          a as ActionId,
          v.filter((c): c is string => typeof c === 'string'),
        );
      }
    },
  };
  return api;
}
