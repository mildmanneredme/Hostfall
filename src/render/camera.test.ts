import { describe, expect, it } from 'vitest';
import { GameCamera, MIN_VIEW_WIDTH, OVERSCROLL } from './camera';

const MAP = { width: 384, depth: 384 };

function make(aspect = 16 / 9): GameCamera {
  const cam = new GameCamera(MAP);
  cam.setViewport(1600 * aspect, 1600);
  return cam;
}

describe('GameCamera zoom', () => {
  it('starts at the widest zoom with the map centred', () => {
    const cam = make();
    expect(cam.width).toBeCloseTo(cam.maxViewWidth(), 6);
    expect(cam.centreX).toBeCloseTo(192, 6);
    expect(cam.centreZ).toBeCloseTo(192, 6);
  });

  it('whole map fits on screen at the widest zoom', () => {
    for (const aspect of [0.5, 1, 16 / 9, 3]) {
      const cam = make(aspect);
      expect(cam.width).toBeGreaterThanOrEqual(MAP.width - 1e-6);
      expect(cam.groundDepth).toBeGreaterThanOrEqual(MAP.depth - 1e-6);
    }
  });

  it('clamps zoom between 25 m across and the whole map', () => {
    const cam = make();
    cam.setWidth(1);
    expect(cam.width).toBe(MIN_VIEW_WIDTH);
    cam.setWidth(1e9);
    expect(cam.width).toBeCloseTo(cam.maxViewWidth(), 6);
    cam.zoomAt(1e-6);
    expect(cam.width).toBe(MIN_VIEW_WIDTH);
    cam.zoomAt(1e6);
    expect(cam.width).toBeCloseTo(cam.maxViewWidth(), 6);
  });

  it('zoomAt keeps the ground point under the pointer fixed', () => {
    const cam = make();
    cam.setWidth(120);
    cam.panTo(150, 170);
    const before = { x: 0, z: 0 };
    const after = { x: 0, z: 0 };
    cam.groundAt(0.4, -0.3, before);
    cam.zoomAt(0.5, 0.4, -0.3);
    cam.groundAt(0.4, -0.3, after);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.z).toBeCloseTo(before.z, 6);
    expect(cam.width).toBeCloseTo(60, 6);
  });

  it('steps through Close, Battle, Theatre and Strategic and stops at the ends', () => {
    const cam = make();
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) seen.push(cam.stepZoom(-1));
    expect(seen).toEqual(['Theatre', 'Battle', 'Close', 'Close', 'Close']);
    expect(cam.width).toBe(25);
    const up: string[] = [];
    for (let i = 0; i < 5; i++) up.push(cam.stepZoom(1));
    expect(up).toEqual(['Battle', 'Theatre', 'Strategic', 'Strategic', 'Strategic']);
    expect(cam.width).toBeCloseTo(cam.maxViewWidth(), 6);
  });

  it('stop widths are 25, 80 and 200 m before the whole map', () => {
    const stops = make().zoomStops();
    expect([stops.Close, stops.Battle, stops.Theatre]).toEqual([25, 80, 200]);
    expect(stops.Strategic).toBeGreaterThan(200);
  });

  it('zooming out near an edge keeps the view over the map', () => {
    const cam = make();
    cam.setWidth(50);
    cam.panTo(0, 0);
    cam.zoomAt(100, 0, 0);
    expect(cam.centreX).toBeCloseTo(192, 6);
    expect(cam.centreZ).toBeCloseTo(192, 6);
  });
});

describe('GameCamera pan', () => {
  it('stops at the map edge plus a small overscroll', () => {
    const cam = make();
    cam.setWidth(80);
    cam.panTo(-1e6, -1e6);
    expect(cam.centreX).toBeCloseTo(40 - OVERSCROLL, 6);
    const halfDepth = cam.groundDepth / 2;
    expect(cam.centreZ).toBeCloseTo(halfDepth - OVERSCROLL, 6);
    cam.panTo(1e6, 1e6);
    expect(cam.centreX).toBeCloseTo(MAP.width - 40 + OVERSCROLL, 6);
    expect(cam.centreZ).toBeCloseTo(MAP.depth - halfDepth + OVERSCROLL, 6);
  });

  it('panBy moves in metres and panByScreen drags the ground with the pointer', () => {
    const cam = make();
    cam.setWidth(80);
    cam.panTo(192, 192);
    cam.panBy(10, -5);
    expect([cam.centreX, cam.centreZ]).toEqual([202, 187]);
    const g0 = { x: 0, z: 0 };
    const g1 = { x: 0, z: 0 };
    cam.groundAt(0.25, 0.25, g0);
    cam.panByScreen(0.5, -0.2);
    cam.groundAt(0.25 + 0.5, 0.25 - 0.2, g1);
    expect(g1.x).toBeCloseTo(g0.x, 6);
    expect(g1.z).toBeCloseTo(g0.z, 6);
  });

  it('is centred whenever the whole map is visible, whatever the pan', () => {
    const cam = make();
    cam.panTo(5, 5);
    expect([cam.centreX, cam.centreZ]).toEqual([192, 192]);
  });

  it('re-clamps when the viewport changes', () => {
    const cam = make();
    cam.setWidth(80);
    cam.panTo(1e6, 1e6);
    cam.setViewport(300, 1600);
    const maxX = MAP.width - cam.width / 2 + OVERSCROLL;
    expect(cam.centreX).toBeLessThanOrEqual(maxX + 1e-6);
  });
});

describe('GameCamera projection', () => {
  it('is orthographic with fixed pitch and yaw looking north', () => {
    const cam = make();
    cam.panTo(100, 100);
    cam.setWidth(80);
    const c = cam.camera;
    const dir = c.getWorldDirection(c.position.clone());
    expect(dir.x).toBeCloseTo(0, 6);
    expect(dir.y).toBeCloseTo(-Math.sin((55 * Math.PI) / 180), 6);
    expect(dir.z).toBeCloseTo(-Math.cos((55 * Math.PI) / 180), 6);
    expect(c.right - c.left).toBeCloseTo(80, 6);
  });
});
