import { describe, expect, it } from 'vitest';
import { createRecogniser } from './gestures';
import { createMapper, type MapperContext } from './mapper';
import type { Gesture, HitKind, Intent, Point, PointerKind, PointerSample } from './types';

// Synthetic event streams: no DOM, no device.

function sample(
  kind: PointerKind,
  id: number,
  x: number,
  y: number,
  t: number,
  extra: Partial<PointerSample> = {},
): PointerSample {
  return { id, kind, x, y, t, button: 0, shift: false, ctrl: false, ...extra };
}

function rig(hit: (p: Point) => HitKind = () => 'none', selected = false) {
  const gestures: Gesture[] = [];
  const intents: Intent[] = [];
  const state = { selected };
  const ctx: MapperContext = { hit, hasSelection: () => state.selected };
  const mapper = createMapper(ctx, (i) => intents.push(i));
  const kinds: PointerKind[] = [];
  const rec = createRecogniser(
    (g) => {
      gestures.push(g);
      mapper.gesture(g);
    },
    (k) => kinds.push(k),
  );
  return { rec, mapper, gestures, intents, kinds, state };
}

const types = (gs: Gesture[]) => gs.map((g) => g.type);

describe('recogniser', () => {
  it('a press and release without movement is a tap', () => {
    const { rec, gestures } = rig();
    rec.down(sample('mouse', 1, 50, 50, 0));
    rec.up(sample('mouse', 1, 50, 50, 80));
    expect(types(gestures)).toEqual(['tap']);
  });

  it('uses 4 px to start a mouse drag and 8 px for touch', () => {
    const mouse = rig();
    mouse.rec.down(sample('mouse', 1, 0, 0, 0));
    mouse.rec.move(sample('mouse', 1, 3, 0, 10));
    expect(types(mouse.gestures)).toEqual([]);
    mouse.rec.move(sample('mouse', 1, 5, 0, 20));
    expect(types(mouse.gestures)).toEqual(['dragStart']);

    const touch = rig();
    touch.rec.down(sample('touch', 1, 0, 0, 0));
    touch.rec.move(sample('touch', 1, 7, 0, 10));
    expect(types(touch.gestures)).toEqual([]);
    touch.rec.move(sample('touch', 1, 9, 0, 20));
    expect(types(touch.gestures)).toEqual(['dragStart']);
  });

  it('two taps close together are a tap then a double tap', () => {
    const { rec, gestures } = rig();
    rec.down(sample('touch', 1, 50, 50, 0));
    rec.up(sample('touch', 1, 50, 50, 60));
    rec.down(sample('touch', 2, 52, 51, 150));
    rec.up(sample('touch', 2, 52, 51, 200));
    expect(types(gestures)).toEqual(['tap', 'doubleTap']);
  });

  it('two taps too far apart in time are two taps', () => {
    const { rec, gestures } = rig();
    rec.down(sample('touch', 1, 50, 50, 0));
    rec.up(sample('touch', 1, 50, 50, 60));
    rec.down(sample('touch', 2, 50, 50, 700));
    rec.up(sample('touch', 2, 50, 50, 760));
    expect(types(gestures)).toEqual(['tap', 'tap']);
  });

  it('holding still for 350 ms fires a long press, and a drag after it is marked', () => {
    const { rec, gestures } = rig();
    rec.down(sample('touch', 1, 100, 100, 0));
    rec.advance(300);
    expect(types(gestures)).toEqual([]);
    rec.advance(360);
    expect(types(gestures)).toEqual(['longPress']);
    rec.move(sample('touch', 1, 120, 100, 400));
    const start = gestures.find((g) => g.type === 'dragStart');
    expect(start && start.type === 'dragStart' && start.afterLongPress).toBe(true);
    rec.up(sample('touch', 1, 120, 100, 450));
    expect(types(gestures)).toEqual(['longPress', 'dragStart', 'dragEnd']);
  });

  it('a held mouse button is a slow click, not a long press', () => {
    const { rec, gestures } = rig();
    rec.down(sample('mouse', 1, 100, 100, 0));
    rec.advance(500);
    rec.up(sample('mouse', 1, 100, 100, 600));
    expect(types(gestures)).toEqual(['tap']);
  });

  it('a long press released in place is not also a tap', () => {
    const { rec, gestures } = rig();
    rec.down(sample('touch', 1, 100, 100, 0));
    rec.advance(400);
    rec.up(sample('touch', 1, 100, 100, 450));
    expect(types(gestures)).toEqual(['longPress']);
  });

  it('two fingers pinch: spreading zooms in, and no tap is produced on release', () => {
    const { rec, gestures } = rig();
    rec.down(sample('touch', 1, 100, 100, 0));
    rec.down(sample('touch', 2, 200, 100, 5));
    rec.move(sample('touch', 2, 300, 100, 20));
    const pinch = gestures.find((g) => g.type === 'pinch');
    expect(pinch && pinch.type === 'pinch' && pinch.factor).toBeGreaterThan(1);
    rec.up(sample('touch', 2, 300, 100, 40));
    rec.up(sample('touch', 1, 100, 100, 45));
    expect(types(gestures)).not.toContain('tap');
  });

  it('wheel zooms about the pointer; scrolling down zooms out; ctrl is a trackpad pinch', () => {
    const { rec, gestures } = rig();
    rec.wheel({ x: 10, y: 20, deltaY: 100, ctrl: false });
    rec.wheel({ x: 10, y: 20, deltaY: -100, ctrl: false });
    rec.wheel({ x: 10, y: 20, deltaY: -5, ctrl: true });
    const [down, up, pinch] = gestures as Extract<Gesture, { type: 'wheel' }>[];
    expect(down!.factor).toBeLessThan(1);
    expect(up!.factor).toBeGreaterThan(1);
    expect(down!.focus).toEqual({ x: 10, y: 20 });
    // The same delta zooms further with ctrl (pinch deltas are small).
    expect(Math.abs(Math.log(pinch!.factor) / 5)).toBeGreaterThan(
      Math.abs(Math.log(up!.factor) / 100),
    );
  });

  it('reports the input mode as the last pointer kind', () => {
    const { rec, kinds } = rig();
    rec.down(sample('touch', 1, 0, 0, 0));
    rec.up(sample('touch', 1, 0, 0, 10));
    rec.down(sample('mouse', 2, 0, 0, 500));
    rec.up(sample('mouse', 2, 0, 0, 510));
    expect(kinds).toEqual(['touch', 'mouse']);
    expect(rec.lastKind).toBe('mouse');
  });

  it('cancel ends a drag without a tap', () => {
    const { rec, gestures } = rig();
    rec.down(sample('touch', 1, 0, 0, 0));
    rec.move(sample('touch', 1, 30, 0, 10));
    rec.cancel(1);
    expect(types(gestures)).toEqual(['dragStart', 'dragCancel']);
  });
});

describe('mapper: mouse', () => {
  it('left click selects, shift adds, ctrl selects similar', () => {
    const { rec, intents } = rig();
    rec.down(sample('mouse', 1, 5, 5, 0));
    rec.up(sample('mouse', 1, 5, 5, 50));
    rec.down(sample('mouse', 2, 80, 5, 900, { shift: true }));
    rec.up(sample('mouse', 2, 80, 5, 950, { shift: true }));
    rec.down(sample('mouse', 3, 160, 5, 1800, { ctrl: true }));
    rec.up(sample('mouse', 3, 160, 5, 1850, { ctrl: true }));
    expect(intents).toEqual([
      { type: 'selectAt', point: { x: 5, y: 5 }, additive: false },
      { type: 'selectAt', point: { x: 80, y: 5 }, additive: true },
      { type: 'selectSimilar', point: { x: 160, y: 5 } },
    ]);
  });

  it('double click selects all of the type', () => {
    const { rec, intents } = rig();
    rec.down(sample('mouse', 1, 5, 5, 0));
    rec.up(sample('mouse', 1, 5, 5, 40));
    rec.down(sample('mouse', 2, 5, 5, 120));
    rec.up(sample('mouse', 2, 5, 5, 160));
    expect(intents.map((i) => i.type)).toEqual(['selectAt', 'selectSimilar']);
  });

  it('two quick right-click orders both go through, with the second target and shift state', () => {
    const { rec, intents, state } = rig();
    state.selected = true;
    rec.down(sample('mouse', 1, 10, 10, 0, { button: 2 }));
    rec.up(sample('mouse', 1, 10, 10, 30, { button: 2 }));
    rec.down(sample('mouse', 2, 15, 10, 120, { button: 2, shift: true }));
    rec.up(sample('mouse', 2, 15, 10, 150, { button: 2, shift: true }));
    expect(intents).toEqual([
      { type: 'contextCommand', point: { x: 10, y: 10 }, queued: false },
      { type: 'contextCommand', point: { x: 15, y: 10 }, queued: true },
    ]);
  });

  it('left drag is a box select, shift adds', () => {
    const { rec, intents } = rig();
    rec.down(sample('mouse', 1, 10, 10, 0, { shift: true }));
    rec.move(sample('mouse', 1, 40, 30, 20, { shift: true }));
    rec.move(sample('mouse', 1, 90, 70, 40, { shift: true }));
    rec.up(sample('mouse', 1, 90, 70, 60, { shift: true }));
    expect(intents).toEqual([
      {
        type: 'selectArea',
        shape: { kind: 'rect', x0: 10, y0: 10, x1: 90, y1: 70 },
        additive: true,
      },
    ]);
  });

  it('right click orders only with a selection; shift queues', () => {
    const r = rig();
    r.rec.down(sample('mouse', 1, 5, 5, 0, { button: 2 }));
    r.rec.up(sample('mouse', 1, 5, 5, 30, { button: 2 }));
    expect(r.intents).toEqual([]);
    r.state.selected = true;
    r.rec.down(sample('mouse', 2, 50, 50, 900, { button: 2, shift: true }));
    r.rec.up(sample('mouse', 2, 50, 50, 930, { button: 2, shift: true }));
    expect(r.intents).toEqual([{ type: 'contextCommand', point: { x: 50, y: 50 }, queued: true }]);
  });

  it('right drag is face and frontage', () => {
    const { rec, intents, state } = rig();
    state.selected = true;
    rec.down(sample('mouse', 1, 100, 100, 0, { button: 2 }));
    rec.move(sample('mouse', 1, 150, 100, 20, { button: 2 }));
    rec.up(sample('mouse', 1, 220, 100, 40, { button: 2 }));
    expect(intents).toEqual([
      { type: 'faceDrag', from: { x: 100, y: 100 }, to: { x: 220, y: 100 }, queued: false },
    ]);
  });

  it('middle drag pans', () => {
    const { rec, intents } = rig();
    rec.down(sample('mouse', 1, 100, 100, 0, { button: 1 }));
    rec.move(sample('mouse', 1, 110, 100, 20, { button: 1 }));
    rec.move(sample('mouse', 1, 125, 104, 40, { button: 1 }));
    rec.up(sample('mouse', 1, 125, 104, 60, { button: 1 }));
    const pans = intents.filter(
      (i): i is Extract<Intent, { type: 'cameraPan' }> => i.type === 'cameraPan',
    );
    expect(pans.reduce((a, p) => a + p.dx, 0)).toBe(25);
    expect(pans.reduce((a, p) => a + p.dy, 0)).toBe(4);
    expect(intents.every((i) => i.type === 'cameraPan')).toBe(true);
  });

  it('A then click is an attack-move, once', () => {
    const { rec, mapper, intents, state } = rig();
    state.selected = true;
    mapper.armAttackMove();
    rec.down(sample('mouse', 1, 70, 70, 0));
    rec.up(sample('mouse', 1, 70, 70, 30));
    rec.down(sample('mouse', 2, 90, 90, 900));
    rec.up(sample('mouse', 2, 90, 90, 930));
    expect(intents.map((i) => i.type)).toEqual(['attackMove', 'selectAt']);
    expect(mapper.modes.attackMove).toBe(false);
  });
});

describe('mapper: touch', () => {
  const hitAt = (p: Point): HitKind =>
    p.x < 100 ? 'squad' : p.x < 200 ? 'selectedSquad' : p.x < 300 ? 'enemy' : 'none';

  function tapAt(r: ReturnType<typeof rig>, x: number, y: number, t: number): void {
    r.rec.down(sample('touch', 1, x, y, t));
    r.rec.up(sample('touch', 1, x, y, t + 50));
  }

  it('tapping a squad selects it; multi adds', () => {
    const r = rig(hitAt);
    tapAt(r, 40, 40, 0);
    r.mapper.setMode('multi', true);
    tapAt(r, 60, 40, 1000);
    expect(r.intents).toEqual([
      { type: 'selectAt', point: { x: 40, y: 40 }, additive: false },
      { type: 'selectAt', point: { x: 60, y: 40 }, additive: true },
    ]);
  });

  it('with a selection, tapping ground or an enemy is a smart order; queue toggles queuing', () => {
    const r = rig(hitAt, true);
    tapAt(r, 250, 40, 0);
    r.mapper.setMode('queue', true);
    tapAt(r, 400, 40, 1000);
    expect(r.intents).toEqual([
      { type: 'contextCommand', point: { x: 250, y: 40 }, queued: false },
      { type: 'contextCommand', point: { x: 400, y: 40 }, queued: true },
    ]);
  });

  it('tapping empty ground with nothing selected deselects', () => {
    const r = rig(hitAt, false);
    tapAt(r, 400, 40, 0);
    expect(r.intents).toEqual([{ type: 'selectAt', point: { x: 400, y: 40 }, additive: false }]);
  });

  it('double tapping a squad selects all of its type; a double tap on ground is two ordinary taps', () => {
    const r = rig(hitAt);
    tapAt(r, 40, 40, 0);
    tapAt(r, 42, 41, 150);
    expect(r.intents.map((i) => i.type)).toEqual(['selectAt', 'selectSimilar']);
    const g = rig(hitAt, true);
    tapAt(g, 400, 40, 0);
    tapAt(g, 410, 40, 150);
    // The second quick tap is not lost: a player correcting a move taps the ground twice.
    expect(g.intents).toEqual([
      { type: 'contextCommand', point: { x: 400, y: 40 }, queued: false },
      { type: 'contextCommand', point: { x: 410, y: 40 }, queued: false },
    ]);
  });

  it('a one-finger drag on empty ground pans, including the distance spent on the threshold', () => {
    const r = rig(hitAt);
    r.rec.down(sample('touch', 1, 400, 100, 0));
    r.rec.move(sample('touch', 1, 420, 100, 20));
    r.rec.move(sample('touch', 1, 450, 100, 40));
    r.rec.up(sample('touch', 1, 450, 100, 60));
    const pans = r.intents.filter(
      (i): i is Extract<Intent, { type: 'cameraPan' }> => i.type === 'cameraPan',
    );
    expect(pans.reduce((a, p) => a + p.dx, 0)).toBe(50);
    expect(r.intents.every((i) => i.type === 'cameraPan')).toBe(true);
  });

  it('a drag starting on a selected squad is face and frontage', () => {
    const r = rig(hitAt, true);
    r.rec.down(sample('touch', 1, 150, 100, 0));
    r.rec.move(sample('touch', 1, 160, 120, 20));
    r.rec.up(sample('touch', 1, 180, 160, 60));
    expect(r.intents).toEqual([
      { type: 'faceDrag', from: { x: 150, y: 100 }, to: { x: 180, y: 160 }, queued: false },
    ]);
  });

  it('long press then drag draws a lasso and selects the area', () => {
    const r = rig(hitAt);
    r.rec.down(sample('touch', 1, 400, 100, 0));
    r.rec.advance(400);
    r.rec.move(sample('touch', 1, 440, 100, 450));
    r.rec.move(sample('touch', 1, 440, 160, 500));
    r.rec.move(sample('touch', 1, 400, 160, 550));
    expect(r.mapper.preview()?.purpose).toBe('lasso');
    r.rec.up(sample('touch', 1, 400, 160, 600));
    expect(r.intents).toHaveLength(1);
    const i = r.intents[0]!;
    expect(i.type).toBe('selectArea');
    if (i.type === 'selectArea' && i.shape.kind === 'lasso') {
      expect(i.shape.points.length).toBeGreaterThanOrEqual(4);
      expect(i.shape.points[0]).toEqual({ x: 400, y: 100 });
    } else {
      throw new Error('expected a lasso');
    }
    expect(r.mapper.preview()).toBeNull();
  });

  it('Select mode makes the next drag a lasso, then exits', () => {
    const r = rig(hitAt);
    r.mapper.setMode('select', true);
    r.rec.down(sample('touch', 1, 400, 100, 0));
    r.rec.move(sample('touch', 1, 430, 100, 20));
    r.rec.up(sample('touch', 1, 430, 140, 60));
    expect(r.intents[0]?.type).toBe('selectArea');
    expect(r.mapper.modes.select).toBe(false);
    // The next drag pans again.
    r.rec.down(sample('touch', 1, 400, 100, 1000));
    r.rec.move(sample('touch', 1, 430, 100, 1020));
    r.rec.up(sample('touch', 1, 430, 100, 1060));
    expect(r.intents[r.intents.length - 1]?.type).toBe('cameraPan');
  });

  it('Paint mode turns a drag into a path, then exits; taps do nothing meanwhile', () => {
    const r = rig(hitAt, true);
    r.mapper.setMode('paint', true);
    tapAt(r, 400, 40, 0);
    expect(r.intents).toEqual([]);
    r.rec.down(sample('touch', 1, 400, 100, 1000));
    for (let i = 1; i <= 10; i++)
      r.rec.move(sample('touch', 1, 400 + i * 20, 100 + i * 5, 1000 + i * 10));
    r.rec.up(sample('touch', 1, 600, 150, 1200));
    const path = r.intents[0];
    expect(path?.type).toBe('paintPath');
    if (path?.type === 'paintPath') expect(path.points.length).toBeGreaterThan(5);
    expect(r.mapper.modes.paint).toBe(false);
  });

  it('attack-move button then tap issues an attack-move', () => {
    const r = rig(hitAt, true);
    r.mapper.setMode('attackMove', true);
    tapAt(r, 400, 40, 0);
    expect(r.intents).toEqual([{ type: 'attackMove', point: { x: 400, y: 40 }, queued: false }]);
    expect(r.mapper.modes.attackMove).toBe(false);
  });

  it('pinch zooms and pans the camera', () => {
    const r = rig(hitAt);
    r.rec.down(sample('touch', 1, 100, 100, 0));
    r.rec.down(sample('touch', 2, 200, 100, 5));
    r.rec.move(sample('touch', 2, 300, 100, 20));
    expect(r.intents.some((i) => i.type === 'cameraZoom')).toBe(true);
  });

  it('modes Select, Paint and attack-move are mutually exclusive', () => {
    const r = rig();
    r.mapper.setMode('select', true);
    r.mapper.setMode('paint', true);
    expect(r.mapper.modes.select).toBe(false);
    expect(r.mapper.modes.paint).toBe(true);
    r.mapper.armAttackMove();
    expect(r.mapper.modes.paint).toBe(false);
  });
});
