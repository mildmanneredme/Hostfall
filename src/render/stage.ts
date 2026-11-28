import { Color, Scene, WebGLRenderer } from 'three';
import { GameCamera } from './camera';
import { createTerrain, type Terrain } from './terrain/terrain';
import { createUnitRenderer, type UnitRenderer } from './units/unitRenderer';
import { createTestField } from './terrain/heightField';

export interface RenderStats {
  /** Draw calls issued by the last frame. */
  readonly calls: number;
  /** Triangles drawn by the last frame. */
  readonly triangles: number;
}

export interface Stage {
  readonly camera: GameCamera;
  readonly terrain: Terrain;
  readonly units: UnitRenderer;
  /** Draws one frame. The caller owns the frame loop. */
  render(): void;
  /** Draw calls and triangles of the last frame. */
  stats(): RenderStats;
  dispose(): void;
}

/**
 * The three.js stage: a canvas that fills `container`, resizes with it and draws the
 * terrain through the orthographic game camera. M1 grows this into the full renderer.
 */
export function createStage(container: HTMLElement): Stage {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const canvas = renderer.domElement;
  canvas.id = 'game';
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const scene = new Scene();
  scene.background = new Color(0x10151c);

  // Placeholder map until real maps arrive in M3-T1.
  const terrain = createTerrain(createTestField());
  scene.add(terrain.group);
  const units = createUnitRenderer({
    heightTexture: terrain.heightTexture,
    samples: terrain.samples,
    cellSize: terrain.cellSize,
    renderer,
  });
  scene.add(units.group);
  const camera = new GameCamera({ width: terrain.size, depth: terrain.size });

  let viewportWidth = 1;
  const view = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, pixelsPerMetre: 1 };

  function resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    viewportWidth = w;
    const h = Math.max(1, Math.floor(height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.setViewport(w, h);
  }

  const observer = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (rect) resize(rect.width, rect.height);
  });
  observer.observe(container);
  resize(container.clientWidth, container.clientHeight);
  camera.setWidth(camera.zoomStops().Theatre);

  const info = renderer.info;
  const frameStats = { calls: 0, triangles: 0 };

  return {
    camera,
    terrain,
    units,
    render() {
      const halfW = camera.width / 2;
      const halfD = camera.groundDepth / 2;
      view.minX = camera.centreX - halfW;
      view.maxX = camera.centreX + halfW;
      view.minZ = camera.centreZ - halfD;
      view.maxZ = camera.centreZ + halfD;
      view.pixelsPerMetre = viewportWidth / camera.width;
      units.setView(view);
      renderer.render(scene, camera.camera);
      frameStats.calls = info.render.calls;
      frameStats.triangles = info.render.triangles;
    },
    stats: () => frameStats,
    dispose() {
      observer.disconnect();
      units.dispose();
      terrain.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
