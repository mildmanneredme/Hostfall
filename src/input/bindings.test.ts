import { describe, expect, it, vi } from 'vitest';
import {
  attachKeyboard,
  BINDINGS_KEY,
  chordOf,
  createBindings,
  createControlGroups,
  DEFAULT_BINDINGS,
  DEFAULT_SETTINGS,
  GROUP_DOUBLE_TAP_MS,
  loadBindings,
  loadSettings,
  normaliseChord,
  saveBindings,
  saveSettings,
  Selection,
  SETTINGS_KEY,
  type ActionId,
  type KeyValueStorage,
  type SquadTable,
} from './index';

const key = (
  code: string,
  mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {},
) => ({
  code,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe('bindings', () => {
  it('resolves exact chords, so Ctrl+1 assigns and 1 recalls', () => {
    const b = createBindings();
    expect(b.resolve(key('Digit3'), false)).toEqual(['groupRecall3']);
    expect(b.resolve(key('Digit3', { ctrlKey: true }), false)).toEqual(['groupAssign3']);
    expect(b.resolve(key('Digit3', { metaKey: true }), false)).toEqual(['groupAssign3']); // Cmd works as Ctrl
    expect(b.resolve(key('Digit3', { shiftKey: true }), true)).toEqual(['formationWedge']);
    expect(b.resolve(key('KeyJ'), true)).toEqual([]);
    expect(chordOf(key('KeyA', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+KeyA');
  });

  it('Q and E are the ability keys, and only while something is selected', () => {
    const b = createBindings();
    expect(b.resolve(key('KeyQ'), true)).toEqual(['ability1']);
    expect(b.resolve(key('KeyE'), true)).toEqual(['ability2']);
    expect(b.resolve(key('KeyQ'), false)).toEqual([]);
  });

  it('A pans left with nothing selected and arms attack-move once something is selected', () => {
    const b = createBindings();
    expect(b.resolve(key('KeyA'), false)).toEqual(['panLeft']);
    expect(b.resolve(key('KeyA'), true)).toEqual(['attackMove']);
    // Keys that need no selection are unaffected by it.
    expect(b.resolve(key('KeyD'), true)).toEqual(['panRight']);
    expect(b.resolve(key('Escape'), true)).toEqual(['pause']);
  });

  it('rebinding takes a chord from the action that had it and is stored as overrides only', () => {
    const b = createBindings();
    expect(b.overrides()).toEqual({});
    const lost = b.rebind('hold', ['KeyA']);
    expect(lost.sort()).toEqual(['attackMove', 'panLeft']);
    expect(b.chords('hold')).toEqual(['KeyA']);
    expect(b.chords('attackMove')).toEqual([]);
    expect(b.chords('panLeft')).toEqual(['ArrowLeft']);
    expect(Object.keys(b.overrides()).sort()).toEqual(['attackMove', 'hold', 'panLeft']);
    b.reset();
    expect(b.overrides()).toEqual({});
    expect(b.chords('hold')).toEqual(DEFAULT_BINDINGS.hold);
  });

  it('normalises chords and ignores invalid ones', () => {
    expect(normaliseChord('Shift+Ctrl+KeyA')).toBe('Ctrl+Shift+KeyA');
    expect(normaliseChord('Hyper+KeyA')).toBeNull();
    expect(normaliseChord('')).toBeNull();
    expect(normaliseChord('Ctrl+Ctrl+KeyA')).toBeNull();
    const b = createBindings();
    b.rebind('hold', ['bad chord!', 'Shift+KeyH', 'Shift+KeyH']);
    expect(b.chords('hold')).toEqual(['Shift+KeyH']);
  });
});

describe('settings and remap storage', () => {
  function memory(): KeyValueStorage & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  }

  it('round-trips settings and key remaps', () => {
    const s = memory();
    saveSettings({ edgeScroll: true, haptics: false }, s);
    expect(loadSettings(s)).toEqual({ edgeScroll: true, haptics: false });
    const a = createBindings();
    a.rebind('pause', ['KeyP']);
    saveBindings(a, s);
    const b = createBindings();
    loadBindings(b, s);
    expect(b.chords('pause')).toEqual(['KeyP']);
    expect(b.chords('hold')).toEqual(DEFAULT_BINDINGS.hold);
  });

  it('survives missing, throwing and corrupt storage', () => {
    expect(loadSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    const throwing: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS, throwing)).not.toThrow();
    const corrupt = memory();
    corrupt.data.set(SETTINGS_KEY, '{nope');
    corrupt.data.set(
      BINDINGS_KEY,
      JSON.stringify({ unknownAction: ['KeyZ'], hold: 5, pause: ['KeyP'] }),
    );
    expect(loadSettings(corrupt)).toEqual(DEFAULT_SETTINGS);
    const b = createBindings();
    loadBindings(b, corrupt);
    expect(b.chords('pause')).toEqual(['KeyP']);
    expect(b.chords('hold')).toEqual(DEFAULT_BINDINGS.hold);
  });
});

describe('control groups', () => {
  function rig() {
    const owners = new Map<number, number>([
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 1],
    ]);
    const table = {
      owner: new Proxy({}, { get: (_t, p) => owners.get(Number(p)) }),
      has: (id: number) => owners.has(id),
      centreX: (id: number) => id * 10,
      centreZ: (id: number) => id * 20,
    } as unknown as SquadTable;
    const selection = new Selection();
    const jumps: [number, number][] = [];
    const groups = createControlGroups(
      selection,
      table,
      () => 0,
      (x, z) => void jumps.push([x, z]),
    );
    return { owners, selection, groups, jumps };
  }
  const ids = (s: Selection) => Array.from({ length: s.size }, (_, i) => s.at(i));

  it('assigns the selection, recalls it, and jumps on a double tap', () => {
    const { selection, groups, jumps } = rig();
    selection.add(1);
    selection.add(3);
    groups.assign(2);
    selection.clear();
    groups.press(2, 1000);
    expect(ids(selection)).toEqual([1, 3]);
    expect(jumps).toEqual([]);
    groups.press(2, 1000 + GROUP_DOUBLE_TAP_MS - 1);
    expect(jumps).toEqual([[20, 40]]); // centroid of squads 1 and 3
    // A third quick press starts over: it recalls, it does not jump again.
    groups.press(2, 1000 + GROUP_DOUBLE_TAP_MS);
    expect(jumps).toHaveLength(1);
    // A different number is never a double tap.
    groups.press(5, 5000);
    groups.press(2, 5100);
    expect(jumps).toHaveLength(1);
  });

  it('drops dead squads and squads that changed hands, and ignores bad numbers', () => {
    const { owners, selection, groups } = rig();
    selection.add(1);
    selection.add(2);
    selection.add(3);
    groups.assign(1);
    owners.delete(2);
    owners.set(3, 1);
    groups.onSnapshot();
    expect(groups.size(1)).toBe(1);
    groups.assign(0);
    groups.assign(10);
    groups.press(10, 0);
    expect(groups.size(0)).toBe(0);
    selection.clear();
    groups.recall(1);
    expect(ids(selection)).toEqual([1]);
  });

  it('assigning an empty selection clears the group', () => {
    const { selection, groups } = rig();
    selection.add(1);
    groups.assign(4);
    selection.clear();
    groups.assign(4);
    expect(groups.size(4)).toBe(0);
  });
});

describe('keyboard wiring', () => {
  // A hand-built event target, so the tests need no DOM environment.
  function fakeWindow() {
    const handlers = new Map<string, ((e: unknown) => void)[]>();
    return {
      addEventListener: (t: string, f: (e: unknown) => void) =>
        void handlers.set(t, [...(handlers.get(t) ?? []), f]),
      removeEventListener: (t: string, f: (e: unknown) => void) =>
        void handlers.set(
          t,
          (handlers.get(t) ?? []).filter((x) => x !== f),
        ),
      fire(type: string, e: Record<string, unknown>) {
        const ev = { target: null, defaultPrevented: false, ...e } as Record<string, unknown>;
        ev.preventDefault = () => {
          ev.defaultPrevented = true;
        };
        for (const f of handlers.get(type) ?? []) f(ev);
        return ev;
      },
    };
  }

  function rig(hasSelection = false) {
    const camera = { setKeyPan: vi.fn(), stepZoom: vi.fn() };
    const actions: ActionId[] = [];
    const bindings = createBindings();
    const win = fakeWindow();
    const dispose = attachKeyboard(
      {
        bindings,
        camera: camera as never,
        hasSelection: () => hasSelection,
        onAction: (a) => void actions.push(a),
      },
      win as never,
    );
    const press = (code: string, mods: Record<string, boolean> = {}) =>
      win.fire('keydown', { code, ...mods });
    const release = (code: string) => win.fire('keyup', { code });
    return { camera, actions, press, release, dispose, bindings, win };
  }

  it('pans while a mapped key is held and stops on release', () => {
    const r = rig();
    r.press('KeyD');
    expect(r.camera.setKeyPan).toHaveBeenLastCalledWith(1, 0);
    r.press('ArrowUp');
    expect(r.camera.setKeyPan).toHaveBeenLastCalledWith(1, -1);
    r.release('KeyD');
    r.release('ArrowUp');
    expect(r.camera.setKeyPan).toHaveBeenLastCalledWith(0, 0);
    r.dispose();
  });

  it('steps zoom once per press and passes other actions on', () => {
    const r = rig(true);
    r.press('Equal');
    r.press('Equal', { repeat: true });
    expect(r.camera.stepZoom).toHaveBeenCalledTimes(1);
    expect(r.camera.stepZoom).toHaveBeenCalledWith(-1);
    r.press('KeyA'); // a selection exists: attack-move, not a pan
    r.press('KeyH');
    r.press('Digit2', { ctrlKey: true });
    expect(r.actions).toEqual(['attackMove', 'hold', 'groupAssign2']);
    expect(r.camera.setKeyPan).not.toHaveBeenCalled();
    r.dispose();
  });

  it('prevents the browser default only for keys it handled, and ignores typing in fields', () => {
    const r = rig();
    expect(r.press('Space').defaultPrevented).toBe(true);
    expect(r.press('KeyJ').defaultPrevented).toBe(false);
    r.win.fire('keydown', { code: 'KeyD', target: { tagName: 'INPUT', isContentEditable: false } });
    expect(r.camera.setKeyPan).not.toHaveBeenCalled();
    r.dispose();
  });

  it('keeps pan actions apart when one code is bound with different modifiers', () => {
    const r = rig();
    r.bindings.rebind('panRight', ['Shift+KeyA']);
    r.press('KeyA');
    expect(r.camera.setKeyPan).toHaveBeenLastCalledWith(-1, 0);
    r.release('KeyA');
    r.press('KeyA', { shiftKey: true });
    expect(r.camera.setKeyPan).toHaveBeenLastCalledWith(1, 0);
    r.dispose();
  });

  it('zooms in on the shifted plus key too', () => {
    const r = rig();
    r.press('Equal', { shiftKey: true });
    expect(r.camera.stepZoom).toHaveBeenCalledWith(-1);
    r.dispose();
  });

  it('honours a remap', () => {
    const r = rig();
    r.bindings.rebind('pause', ['KeyP']);
    r.press('Escape');
    r.press('KeyP');
    expect(r.actions).toEqual(['pause']);
    r.dispose();
  });
});
