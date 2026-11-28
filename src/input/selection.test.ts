import { describe, expect, it } from 'vitest';
import { SnapshotWriter, SnapshotReader, createSnapshotBuffer } from '../sim/snapshot';
import { createPicker, insidePolygon, type GroundView } from './picking';
import { Selection } from './selection';
import { createSelectionControl, type ChooserEntry } from './selectionControl';
import { SquadTable } from './squadTable';

interface Sq {
  id: number;
  owner: number;
  type: number;
  /** Centre and half extent in metres. */
  x: number;
  z: number;
  half: number;
  n?: number;
}

/** Builds a table from squads laid out as a ring of soldiers around each centre. */
function tableOf(squads: Sq[]): SquadTable {
  const buffer = createSnapshotBuffer(2048);
  const writer = new SnapshotWriter(buffer);
  writer.begin(1);
  let uid = 0;
  for (const type of [...new Set(squads.map((s) => s.type))].sort()) {
    for (const s of squads.filter((q) => q.type === type)) {
      const n = s.n ?? 4;
      for (let i = 0; i < n; i++) {
        // Corners first so the bounds are exactly centre +- half.
        const dx = i % 2 === 0 ? -s.half : s.half;
        const dz = i < 2 ? -s.half : s.half;
        writer.addSoldier(s.x + dx, s.z + dz, 0, s.type, s.id, 0, 0, s.owner, 0, uid++);
      }
    }
  }
  writer.finish();
  const table = new SquadTable();
  table.update(new SnapshotReader(buffer));
  return table;
}

/** A top-down view: `ppm` pixels per metre on both axes, world origin at the screen origin. */
function view(ppm: number, ppmZ = ppm): GroundView {
  return {
    pixelsPerMetreX: ppm,
    pixelsPerMetreZ: ppmZ,
    toWorld(px, py, out) {
      out.x = px / ppm;
      out.z = py / ppmZ;
    },
    toScreen(x, z, out) {
      out.x = x * ppm;
      out.y = z * ppmZ;
    },
  };
}

function rig(squads: Sq[], ppm = 10) {
  const table = tableOf(squads);
  const selection = new Selection();
  const picker = createPicker(table, view(ppm), selection, () => 0);
  const control = createSelectionControl(
    table,
    picker,
    selection,
    () => 0,
    () => true,
  );
  return { table, selection, picker, control };
}

describe('squad table', () => {
  it('derives bounds, owner, type and strength, and lists ids in ascending order', () => {
    const t = tableOf([
      { id: 7, owner: 1, type: 1, x: 50, z: 60, half: 5, n: 6 },
      { id: 3, owner: 0, type: 0, x: 10, z: 20, half: 2 },
    ]);
    expect(Array.from(t.active.subarray(0, t.present))).toEqual([3, 7]);
    expect([t.minX[3], t.maxX[3], t.minZ[3], t.maxZ[3]]).toEqual([8, 12, 18, 22]);
    expect([t.owner[7], t.unitType[7], t.count[7]]).toEqual([1, 1, 6]);
    expect([t.centreX(7), t.centreZ(7)]).toEqual([50, 60]);
  });

  it('forgets squads that are gone from the next snapshot', () => {
    const t = tableOf([{ id: 3, owner: 0, type: 0, x: 0, z: 0, half: 1 }]);
    expect(t.has(3)).toBe(true);
    const buffer = createSnapshotBuffer(8);
    const w = new SnapshotWriter(buffer);
    w.begin(2);
    w.addSoldier(0, 0, 0, 0, 9, 0, 0, 0, 0, 0);
    w.finish();
    t.update(new SnapshotReader(buffer));
    expect(t.has(3)).toBe(false);
    expect(t.has(9)).toBe(true);
  });
});

describe('selection', () => {
  it('keeps order, toggles, and retains', () => {
    const s = new Selection();
    s.add(5);
    s.add(2);
    s.add(5);
    expect([s.size, s.at(0), s.at(1)]).toEqual([2, 5, 2]);
    s.toggle(5);
    expect([s.size, s.has(5), s.has(2)]).toEqual([1, false, true]);
    s.add(9);
    s.retain((id) => id === 9);
    expect([s.size, s.has(9), s.has(2)]).toEqual([1, true, false]);
    s.only(4);
    expect([s.size, s.has(4), s.has(9)]).toEqual([1, true, false]);
    const v = s.version;
    s.only(4);
    expect(s.version).toBe(v);
    s.clear();
    expect(s.size).toBe(0);
  });
});

describe('picking', () => {
  const squads: Sq[] = [
    { id: 1, owner: 0, type: 0, x: 100, z: 100, half: 6 },
    { id: 2, owner: 1, type: 0, x: 200, z: 100, half: 6 },
  ];

  it('hits inside the footprint plus a body margin and misses outside', () => {
    const { picker } = rig(squads);
    // ppm 10: the squad spans px 940..1060 in x.
    expect(picker.pick(1000, 1000, 'mouse')).toBe(1);
    expect(picker.pick(1000 + 6 * 10 + 14, 1000, 'mouse')).toBe(1);
    expect(picker.pick(1000 + 6 * 10 + 40, 1000, 'mouse')).toBe(-1);
  });

  it('classifies own, selected and enemy squads', () => {
    const { picker, selection } = rig(squads);
    expect(picker.hitKind(1000, 1000, 'mouse')).toBe('squad');
    selection.add(1);
    expect(picker.hitKind(1000, 1000, 'mouse')).toBe('selectedSquad');
    expect(picker.hitKind(2000, 1000, 'mouse')).toBe('enemy');
    expect(picker.hitKind(500, 500, 'mouse')).toBe('none');
  });

  it('a tiny squad still has a finger-sized target on touch, bigger than for a mouse', () => {
    const { picker } = rig([{ id: 1, owner: 0, type: 0, x: 100, z: 100, half: 0.1 }], 10);
    // 20 px from the centre: outside a mouse target, inside a touch one.
    expect(picker.pick(1020, 1000, 'mouse')).toBe(-1);
    expect(picker.pick(1020, 1000, 'touch')).toBe(1);
  });

  it('is pickable at every zoom stop, including Strategic where squads are icons', () => {
    // Pixels per metre at the stops for a 1000 px wide screen: Close, Battle, Theatre, Strategic.
    for (const ppm of [1000 / 25, 1000 / 80, 1000 / 200, 1000 / 768]) {
      const { picker } = rig([{ id: 1, owner: 0, type: 0, x: 100, z: 100, half: 6 }], ppm);
      expect(picker.pick(100 * ppm, 100 * ppm, 'touch')).toBe(1);
      // The target is the squad with its body margin, but never under 24 px from the centre.
      const reach = Math.max((6 + 1.5) * ppm, 24);
      expect(picker.pick(100 * ppm + reach - 2, 100 * ppm, 'touch')).toBe(1);
      expect(picker.pick(100 * ppm + reach + 10, 100 * ppm, 'touch')).toBe(-1);
    }
  });

  it('the nearest squad wins and candidates are listed nearest first', () => {
    const { picker } = rig(
      [
        { id: 1, owner: 0, type: 0, x: 100, z: 100, half: 6 },
        { id: 2, owner: 0, type: 0, x: 108, z: 100, half: 6 },
        { id: 3, owner: 0, type: 0, x: 104, z: 100, half: 6 },
      ],
      10,
    );
    expect(picker.pick(1035, 1000, 'mouse')).toBe(3);
    expect(picker.candidateCount).toBe(3);
    expect(picker.candidates.slice(0, 3).map((c) => c.id)).toEqual([3, 1, 2]);
  });

  it('box and lasso select own squads by centre, never enemies', () => {
    const { picker } = rig(squads);
    const out: number[] = [];
    picker.inShape({ kind: 'rect', x0: 0, y0: 0, x1: 3000, y1: 2000 }, out);
    expect(out).toEqual([1]);
    out.length = 0;
    // The corners given in the "wrong" order still make the same box.
    picker.inShape({ kind: 'rect', x0: 1100, y0: 1100, x1: 900, y1: 900 }, out);
    expect(out).toEqual([1]);
    out.length = 0;
    picker.inShape({ kind: 'rect', x0: 1100, y0: 1100, x1: 1020, y1: 1020 }, out);
    expect(out).toEqual([]);
    out.length = 0;
    picker.inShape(
      {
        kind: 'lasso',
        points: [
          { x: 900, y: 900 },
          { x: 1100, y: 900 },
          { x: 1000, y: 1100 },
        ],
      },
      out,
    );
    expect(out).toEqual([1]);
  });

  it('point in polygon handles concave shapes', () => {
    const l = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 5, y: 10 },
      { x: 5, y: 5 },
      { x: 0, y: 5 },
    ];
    expect(insidePolygon(2, 2, l)).toBe(true);
    expect(insidePolygon(2, 8, l)).toBe(false);
    expect(insidePolygon(8, 8, l)).toBe(true);
    expect(insidePolygon(1, 1, l.slice(0, 2))).toBe(false);
  });
});

describe('selection control', () => {
  const squads: Sq[] = [
    { id: 1, owner: 0, type: 0, x: 100, z: 100, half: 6 },
    { id: 2, owner: 0, type: 1, x: 150, z: 100, half: 6 },
    { id: 3, owner: 0, type: 0, x: 200, z: 100, half: 6 },
    { id: 4, owner: 1, type: 0, x: 250, z: 100, half: 6 },
  ];
  const at = (x: number, z: number) => ({ x: x * 10, y: z * 10 });
  const ids = (r: ReturnType<typeof rig>) =>
    Array.from({ length: r.selection.size }, (_, i) => r.selection.at(i)).sort();

  it('click selects one, shift toggles, empty ground and enemies clear', () => {
    const r = rig(squads);
    r.control.handle({ type: 'selectAt', point: at(100, 100), additive: false });
    expect(ids(r)).toEqual([1]);
    r.control.handle({ type: 'selectAt', point: at(150, 100), additive: true });
    expect(ids(r)).toEqual([1, 2]);
    r.control.handle({ type: 'selectAt', point: at(100, 100), additive: true });
    expect(ids(r)).toEqual([2]);
    r.control.handle({ type: 'selectAt', point: at(250, 100), additive: false });
    expect(ids(r)).toEqual([]);
    r.control.handle({ type: 'selectAt', point: at(100, 100), additive: false });
    r.control.handle({ type: 'selectAt', point: at(10, 10), additive: false });
    expect(ids(r)).toEqual([]);
    // Shift on empty ground keeps the selection.
    r.control.handle({ type: 'selectAt', point: at(100, 100), additive: false });
    r.control.handle({ type: 'selectAt', point: at(10, 10), additive: true });
    expect(ids(r)).toEqual([1]);
  });

  it('area select replaces, additive area unions', () => {
    const r = rig(squads);
    r.control.handle({
      type: 'selectArea',
      shape: { kind: 'rect', x0: 900, y0: 900, x1: 1600, y1: 1100 },
      additive: false,
    });
    expect(ids(r)).toEqual([1, 2]);
    r.control.handle({
      type: 'selectArea',
      shape: { kind: 'rect', x0: 1900, y0: 900, x1: 2100, y1: 1100 },
      additive: true,
    });
    expect(ids(r)).toEqual([1, 2, 3]);
    r.control.handle({
      type: 'selectArea',
      shape: { kind: 'rect', x0: 1900, y0: 900, x1: 2100, y1: 1100 },
      additive: false,
    });
    expect(ids(r)).toEqual([3]);
  });

  it('select similar takes every own squad of that type on screen', () => {
    const table = tableOf(squads);
    const selection = new Selection();
    const picker = createPicker(table, view(10), selection, () => 0);
    const visible = new Set([1]);
    const control = createSelectionControl(
      table,
      picker,
      selection,
      () => 0,
      (id) => visible.has(id),
    );
    control.handle({ type: 'selectSimilar', point: at(100, 100) });
    // Squad 3 is the same type but off screen; the enemy squad 4 is never taken.
    expect(Array.from({ length: selection.size }, (_, i) => selection.at(i))).toEqual([1]);
    visible.add(3);
    visible.add(4);
    control.handle({ type: 'selectSimilar', point: at(100, 100) });
    expect(Array.from({ length: selection.size }, (_, i) => selection.at(i)).sort()).toEqual([
      1, 3,
    ]);
  });

  it('a touch tap on overlapping squads opens a chooser; a mouse click picks the nearest', () => {
    const overlap: Sq[] = [
      { id: 1, owner: 0, type: 0, x: 100, z: 100, half: 6 },
      { id: 2, owner: 0, type: 1, x: 102, z: 100, half: 6 },
    ];
    const r = rig(overlap);
    let opened: readonly ChooserEntry[] | null = null;
    r.control.onChooser((e) => (opened = e));
    r.control.handle({ type: 'selectAt', point: at(100.5, 100), additive: false });
    expect(ids(r)).toEqual([1]);
    expect(opened).toBeNull();

    r.control.clear();
    r.control.setInputKind('touch');
    r.control.handle({ type: 'selectAt', point: at(100.5, 100), additive: false });
    expect(ids(r)).toEqual([]);
    expect(opened).not.toBeNull();
    expect(opened!.map((e) => e.id).sort()).toEqual([1, 2]);
    r.control.chooseFromChooser(2, false);
    expect(ids(r)).toEqual([2]);
    expect(opened).toBeNull();
  });

  it('squads far apart on screen do not open the chooser', () => {
    const r = rig(squads);
    r.control.setInputKind('touch');
    r.control.handle({ type: 'selectAt', point: at(100, 100), additive: false });
    expect(r.control.chooser()).toBeNull();
    expect(ids(r)).toEqual([1]);
  });

  it('forgets squads that die or change hands when a snapshot arrives', () => {
    const r = rig(squads);
    r.control.handle({ type: 'selectAt', point: at(100, 100), additive: false });
    r.control.handle({ type: 'selectAt', point: at(150, 100), additive: true });
    const buffer = createSnapshotBuffer(8);
    const w = new SnapshotWriter(buffer);
    w.begin(2);
    // Squad 1 now belongs to player 1; squad 2 is gone.
    w.addSoldier(100, 100, 0, 0, 1, 0, 0, 1, 0, 0);
    w.finish();
    r.table.update(new SnapshotReader(buffer));
    r.control.onSnapshot();
    expect(ids(r)).toEqual([]);
    expect(r.control.hasSelection()).toBe(false);
  });
});

describe('picking on high ground', () => {
  /** A hill: ground at x >= 50 is drawn 80 px higher on screen (smaller y) than the flat plane. */
  const lift = (x: number): number => (x >= 50 ? 80 : 0);
  const hillView = (ppm: number): GroundView => ({
    pixelsPerMetreX: ppm,
    pixelsPerMetreZ: ppm,
    toWorld(px, py, out) {
      out.x = px / ppm;
      out.z = py / ppm;
    },
    toScreen(x, z, out) {
      out.x = x * ppm;
      out.y = z * ppm - lift(x);
    },
  });

  function hillRig() {
    const table = tableOf([
      { id: 1, owner: 0, type: 0, x: 60, z: 20, half: 2 },
      { id: 2, owner: 0, type: 0, x: 20, z: 20, half: 2 },
    ]);
    const selection = new Selection();
    const picker = createPicker(table, hillView(10), selection, () => 0);
    return { table, selection, picker };
  }

  it('hits a squad where it is drawn, not where the flat ground plane would put it', () => {
    const { picker } = hillRig();
    // Drawn at (600, 120). The flat-plane position (600, 200) is 80 px away and must miss.
    expect(picker.pick(600, 120, 'mouse')).toBe(1);
    expect(picker.pick(600, 200, 'mouse')).toBe(-1);
    // The squad on flat ground is unaffected.
    expect(picker.pick(200, 200, 'mouse')).toBe(2);
  });

  it('box and lasso select by the projected centres', () => {
    const { picker } = hillRig();
    const out: number[] = [];
    picker.inShape({ kind: 'rect', x0: 500, y0: 80, x1: 700, y1: 160 }, out);
    expect(out).toEqual([1]);
    out.length = 0;
    picker.inShape({ kind: 'rect', x0: 500, y0: 160, x1: 700, y1: 240 }, out);
    expect(out).toEqual([]);
  });
});

describe('selecting in melee', () => {
  it('a click picks the own squad even when an enemy centre is nearer the pointer', () => {
    const { selection, control } = rig([
      { id: 1, owner: 0, type: 0, x: 50, z: 50, half: 6 },
      { id: 2, owner: 1, type: 0, x: 52, z: 50, half: 6 },
    ]);
    // 4 px from the enemy's centre and 16 px from the own squad's.
    control.handle({ type: 'selectAt', point: { x: 524, y: 500 }, additive: false });
    expect([...Array(selection.size).keys()].map((i) => selection.at(i))).toEqual([1]);
  });
});
