import { describe, expect, it } from 'vitest';
import { createCameraControl, type CameraLike } from './cameraControl';

/** A flat fake camera: records the pan it was asked for in ground metres. */
function fake() {
  const cam = {
    x: 0,
    z: 0,
    width: 200,
    groundDepth: 200,
    zoomFactor: 1,
    zoomNdc: [0, 0] as [number, number],
    stops: 0,
    panTo(x: number, z: number) {
      cam.x = x;
      cam.z = z;
    },
    panBy(dx: number, dz: number) {
      cam.x += dx;
      cam.z += dz;
    },
    panByScreen(ndcDx: number, ndcDy: number) {
      cam.x += (-ndcDx * cam.width) / 2;
      cam.z += (ndcDy * cam.groundDepth) / 2;
    },
    zoomAt(factor: number, nx: number, ny: number) {
      cam.zoomFactor *= factor;
      cam.zoomNdc = [nx, ny];
    },
    stepZoom(d: 1 | -1) {
      cam.stops += d;
    },
  };
  const clock = { t: 1000 };
  const control = createCameraControl(cam satisfies CameraLike);
  control.setViewport(1000, 500);
  return { cam, control, clock };
}

describe('camera control', () => {
  it('a drag moves the ground with the pointer', () => {
    const { cam, control } = fake();
    control.update(1000);
    control.handle({ type: 'cameraPan', dx: 100, dy: 50 });
    // 100 px of a 1000 px wide, 200 m wide view is 20 m; the ground follows the pointer, so the
    // view centre moves the other way.
    expect(cam.x).toBeCloseTo(-20);
    expect(cam.z).toBeCloseTo(-20);
  });

  it('zooms about the pointer: wheel up zooms in, with the focus in normalised units', () => {
    const { cam, control } = fake();
    control.handle({ type: 'cameraZoom', factor: 2, focus: { x: 750, y: 125 } });
    // factor above 1 means zoom in, which is a camera factor below 1.
    expect(cam.zoomFactor).toBeCloseTo(0.5);
    expect(cam.zoomNdc[0]).toBeCloseTo(0.5);
    expect(cam.zoomNdc[1]).toBeCloseTo(0.5);
  });

  it('jump moves the view to a world point', () => {
    const { cam, control } = fake();
    control.handle({ type: 'cameraJump', point: { x: 12, y: 34 } });
    expect([cam.x, cam.z]).toEqual([12, 34]);
  });

  type Rig = ReturnType<typeof fake>;
  /** Advances one 16 ms frame. */
  const frame = (r: Rig): void => {
    r.clock.t += 16;
    r.control.update(r.clock.t);
  };
  /** A finger drag of `n` frames at `dx` px a frame, then a lift. */
  const drag = (r: Rig, n: number, dx: number): void => {
    r.control.update(r.clock.t);
    for (let i = 0; i < n; i++) {
      frame(r);
      r.control.handle({ type: 'cameraPan', dx, dy: 0, t: r.clock.t });
    }
    frame(r);
    r.control.handle({ type: 'cameraPan', dx: 0, dy: 0, final: true, t: r.clock.t });
  };

  it('touch flings coast and decay; mouse drags do not', () => {
    const touch = fake();
    touch.control.setInputKind('touch');
    drag(touch, 6, 20);
    expect(touch.control.coasting).toBe(true);
    const at = touch.cam.x;
    let prevStep = Infinity;
    for (let i = 0; i < 20; i++) {
      const before = touch.cam.x;
      frame(touch);
      const step = Math.abs(touch.cam.x - before);
      expect(step).toBeLessThanOrEqual(prevStep + 1e-9);
      prevStep = step;
    }
    expect(touch.cam.x).toBeLessThan(at);
    for (let i = 0; i < 400; i++) frame(touch);
    expect(touch.control.coasting).toBe(false);

    const mouse = fake();
    drag(mouse, 6, 20);
    expect(mouse.control.coasting).toBe(false);
  });

  it('fling speed matches the drag speed, whatever the frame rate', () => {
    const r = fake();
    r.control.setInputKind('touch');
    // 20 px every 16 ms is 1.25 px/ms: the first fling frame moves about 16 ms of that.
    drag(r, 8, 20);
    const before = r.cam.x;
    frame(r);
    const px = (Math.abs(r.cam.x - before) / 200) * 1000;
    expect(px).toBeGreaterThan(14);
    expect(px).toBeLessThan(26);
  });

  it('a finger that rests before lifting does not fling', () => {
    const r = fake();
    r.control.setInputKind('touch');
    r.control.update(r.clock.t);
    for (let i = 0; i < 4; i++) {
      frame(r);
      r.control.handle({ type: 'cameraPan', dx: 30, dy: 0, t: r.clock.t });
    }
    for (let i = 0; i < 20; i++) frame(r);
    r.control.handle({ type: 'cameraPan', dx: 0, dy: 0, final: true, t: r.clock.t });
    expect(r.control.coasting).toBe(false);
  });

  it('a pan without an event time (a pinch moving) never flings', () => {
    const r = fake();
    r.control.setInputKind('touch');
    r.control.update(r.clock.t);
    for (let i = 0; i < 6; i++) {
      frame(r);
      r.control.handle({ type: 'cameraPan', dx: 20, dy: 0 });
    }
    frame(r);
    r.control.handle({ type: 'cameraPan', dx: 0, dy: 0, final: true, t: r.clock.t });
    expect(r.control.coasting).toBe(false);
  });

  it('a zoom stop key stops a fling', () => {
    const r = fake();
    r.control.setInputKind('touch');
    drag(r, 5, 25);
    expect(r.control.coasting).toBe(true);
    r.control.stepZoom(-1);
    expect(r.control.coasting).toBe(false);
  });

  it('a short flick still flings when the threshold crossing is the first pan', () => {
    const r = fake();
    r.control.setInputKind('touch');
    // Press at 1000, first pan (the threshold crossing, carrying the crossing move's own time)
    // at 1200, then two more moves and the lift: the press time must not matter.
    r.clock.t = 1200;
    r.control.update(r.clock.t);
    r.control.handle({ type: 'cameraPan', dx: 20, dy: 0, t: 1200 });
    r.control.handle({ type: 'cameraPan', dx: 20, dy: 0, t: 1216 });
    r.control.handle({ type: 'cameraPan', dx: 0, dy: 0, final: true, t: 1232 });
    expect(r.control.coasting).toBe(true);
  });

  it('a new touch stops a fling', () => {
    const r = fake();
    r.control.setInputKind('touch');
    drag(r, 5, 25);
    expect(r.control.coasting).toBe(true);
    r.control.handle({ type: 'cameraZoom', factor: 1.1, focus: { x: 0, y: 0 } });
    expect(r.control.coasting).toBe(false);
  });

  it('held keys pan at a speed proportional to the view, diagonals are not faster', () => {
    const { cam, control } = fake();
    control.update(1000);
    control.setKeyPan(1, 0);
    control.update(2000 - 900);
    const straight = cam.x;
    expect(straight).toBeCloseTo(0.6 * 200 * 0.1, 5);
    cam.x = 0;
    cam.z = 0;
    control.setKeyPan(1, 1);
    control.update(1200);
    expect(Math.hypot(cam.x, cam.z)).toBeCloseTo(straight, 5);
    control.setKeyPan(0, 0);
    const before = cam.x;
    control.update(1300);
    expect(cam.x).toBe(before);
  });

  it('edge scroll is off by default, mouse only, and uses the screen edge band', () => {
    const { cam, control } = fake();
    control.update(1000);
    control.setPointer(2, 250);
    control.update(1100);
    expect(cam.x).toBe(0);
    control.setEdgeScroll(true);
    control.update(1200);
    expect(cam.x).toBeLessThan(0);
    const at = cam.x;
    control.setPointer(500, 250);
    control.update(1300);
    expect(cam.x).toBe(at);
    control.setPointer(998, 250);
    control.update(1400);
    expect(cam.x).toBeGreaterThan(at);
    control.setInputKind('touch');
    const now = cam.x;
    control.update(1500);
    expect(cam.x).toBe(now);
    control.setInputKind('mouse');
    control.clearPointer();
    control.update(1600);
    expect(cam.x).toBe(now);
  });

  it('zoom stops step through the camera', () => {
    const { cam, control } = fake();
    control.stepZoom(1);
    control.stepZoom(-1);
    control.stepZoom(-1);
    expect(cam.stops).toBe(-1);
  });
});
