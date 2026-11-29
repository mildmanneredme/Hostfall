import { ACESFilmicToneMapping, Scene, WebGLRenderer } from 'three';
import { createLook, type Look } from './look/look';
import { GameCamera } from './camera';
import { createTerrain, type Terrain } from './terrain/terrain';
import { createDecor, type Decor } from './decor/decor';
import { createFx, type Fx } from './fx/fx';
import { canopyHeights, scatterDecor, thinSet } from './decor/scatter';
import { createSelectionRings, type SelectionRings } from './units/selectionRings';
import { createOrderLines, type OrderLines } from './units/orderLines';
import { createStructureRenderer, type StructureRenderer } from './structures';
import { createUnitRenderer, type UnitRenderer } from './units/unitRenderer';
import type { MapDef } from '../data/maps';
import { createMapField, createTestField, fieldSize, sampleHeight } from './terrain/heightField';
import { bakeLight, GAME_TEXEL_METRES } from './terrain/lightBake';
import { createPostPipeline, type PostPipeline } from './post/postPipeline';
import { loadUnitModels, type UnitModelReport } from './units/manifest';
import { createSunShadow, type SunShadow } from './look/shadows';
import {
  LOWEST_DECOR_DENSITY,
  QUALITY_PRESETS,
  effectivePixelRatio,
  type QualityName,
  type PostQuality,
} from './quality';

/** Radius kept free of trees and rocks around each seat's start, metres (A-T18). */
const START_CLEARING = 26;

export interface RenderStats {
  /** Draw calls issued by the last frame. */
  readonly calls: number;
  /** Triangles drawn by the last frame. */
  readonly triangles: number;
}

export interface StageInfo {
  readonly pixelRatio: number;
  readonly drawingBufferWidth: number;
  readonly drawingBufferHeight: number;
  /** Unmasked GPU renderer string where the browser exposes it, else null. */
  readonly gpu: string | null;
  readonly quality: QualityName;
  /** Milliseconds the light bake took at load (main thread). */
  readonly lightBakeMs: number;
}

export interface Stage {
  readonly camera: GameCamera;
  readonly terrain: Terrain;
  readonly units: UnitRenderer;
  /** Rings under the selected squads (M4-T3). */
  readonly selection: SelectionRings;
  /** Order lines and destination markers for the selected squads (M4-T4). */
  readonly orders: OrderLines;
  readonly decor: Decor;
  /** Fortresses, halls and towers from the snapshot's structure section (M7). */
  readonly structures: StructureRenderer;
  /** Pooled particles: ambient motes, march dust, Skein spores, Kilnborn embers (art doc 1.8). */
  readonly fx: Fx;
  readonly look: Look;
  /** Sets the clock that drives drifting cloud shadows (seconds). */
  setTime(seconds: number): void;
  /** The post pass settings while Medium or High is active, else null (Low has none). */
  post(): PostPipeline['settings'] | null;
  /** Full-screen passes the last frame spent in post (0 on Low): the debug counter for art doc 1.7. */
  postPasses(): number;
  /** Swaps in the imported unit models listed by the manifest at `url` (procedural units stay otherwise). */
  loadModels(url: string): Promise<UnitModelReport>;
  /** Debug: frames the High chain's AO sampled a stale depth buffer (must stay 0). */
  postMismatchedFrames(): number;
  /** Resolves once the post path for the current quality is built (High's chain loads lazily). */
  postReady(): Promise<void>;
  /** Draws one frame. The caller owns the frame loop. */
  render(): void;
  /** Draw calls and triangles of the last frame. */
  stats(): RenderStats;
  /** Applies a quality preset (pixel-ratio cap and LOD thresholds), optionally overriding the cap. */
  setQuality(name: QualityName, pixelRatioCap?: number): void;
  /** What the canvas is actually rendered at: pixel ratio, drawing-buffer size and GPU name. */
  info(): StageInfo;
  dispose(): void;
}

/**
 * The three.js stage: a canvas that fills `container`, resizes with it and draws the
 * terrain through the orthographic game camera. M1 grows this into the full renderer.
 */
/** `map` swaps the placeholder test terrain for a shipped map, with its feature mask. */
export interface StageOptions {
  /** World y of a water plane over the map (art doc 1.4); omit for a dry map. */
  readonly waterLevel?: number;
}

export function createStage(
  container: HTMLElement,
  map?: MapDef,
  options: StageOptions = {},
): Stage {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const canvas = renderer.domElement;
  canvas.id = 'game';
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  // Physically based output: ACES filmic tone mapping on Low (drawing straight to the canvas);
  // Medium and High tone-map in the post pass instead, and the renderer skips it for targets.
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();

  const field = map ? createMapField(map) : createTestField();
  const look = createLook(fieldSize(field), { renderer });
  renderer.toneMappingExposure = look.preset.exposure;
  const bakeStart = performance.now();
  // Scenery is scattered first so its canopies and rocks join the light bake (long baked
  // shadows, darker forest floor). The bake uses the sparsest density any
  // preset draws (Low's), and every preset draws a superset of it, so no shadow falls from a
  // tree that is not there. Medium and High's extra trees have no baked shadow.
  const mapSize = fieldSize(field);
  const decorSet = scatterDecor({
    size: mapSize,
    seed: map?.seed ?? 1,
    heightAt: (x, z) => sampleHeight(field, x, z),
    // Each seat's start is a base: no trees or rocks where the first structures go up.
    clearings: (map?.starts ?? []).map((p) => ({ x: p.x, z: p.z, radius: START_CLEARING })),
  });
  look.setLightBake(
    bakeLight(field, look.preset.sunDirection, {
      texelMetres: GAME_TEXEL_METRES,
      extraHeight: canopyHeights(thinSet(decorSet, LOWEST_DECOR_DENSITY)),
    }),
  );
  const lightBakeMs = performance.now() - bakeStart;
  const terrain = createTerrain(field, look, map, options);
  scene.add(terrain.group);
  const decor = createDecor({
    look,
    heightTexture: terrain.heightTexture,
    samples: terrain.samples,
    cellSize: terrain.cellSize,
    set: decorSet,
  });
  scene.add(decor.group);
  const structures = createStructureRenderer({
    look,
    heightTexture: terrain.heightTexture,
    samples: terrain.samples,
    cellSize: terrain.cellSize,
  });
  scene.add(structures.group);
  const units = createUnitRenderer({
    look,
    heightTexture: terrain.heightTexture,
    samples: terrain.samples,
    cellSize: terrain.cellSize,
    renderer,
  });
  scene.add(units.group);
  const selection = createSelectionRings({
    look,
    heightTexture: terrain.heightTexture,
    samples: terrain.samples,
    cellSize: terrain.cellSize,
  });
  scene.add(selection.mesh);
  const fx = createFx({
    look,
    heightTexture: terrain.heightTexture,
    samples: terrain.samples,
    cellSize: terrain.cellSize,
  });
  scene.add(fx.particles.group);
  const orders = createOrderLines((x, z) => terrain.heightAt(x, z));
  scene.add(orders.object);
  const camera = new GameCamera({ width: terrain.size, depth: terrain.size });

  /** Post pass on: the scene is drawn linear into a target and the pass tone-maps; else the canvas. */
  function applyPost(next: PostPipeline | null, wanted: PostQuality | null): void {
    post?.dispose();
    post = next;
    if (post && wanted) {
      const s = post.settings;
      const grade = look.preset.grade;
      s.toneMap = true;
      s.encodeOutput = true;
      s.exposure = look.preset.exposure;
      s.shadowTint.set(...grade.shadowTint);
      s.highlightTint.set(...grade.highlightTint);
      s.saturation = grade.saturation;
      s.vignette = grade.vignette;
      s.bloomStrength = wanted.bloomStrength;
      s.bloomThreshold = wanted.bloomThreshold;
    }
    scene.background = post ? look.hazeLinear : look.hazeDisplay;
    // Layer 1 holds the flat L3 icons: in the main pass on Low, but after the post pass when
    // there is one (the pipeline draws that layer itself).
    if (post) camera.camera.layers.disable(1);
    else camera.camera.layers.enable(1);
  }

  let shadow: SunShadow | null = null;
  function applyShadow(size: number | null): void {
    if (shadow && shadow.size === size) return;
    shadow?.dispose();
    shadow = size === null ? null : createSunShadow(renderer, look, size);
    units.setShadowCasting(shadow !== null);
  }

  let viewportWidth = 1;
  let viewportHeight = 1;
  /** The stage clock (seconds) from `setTime`: effects derive their state from it. */
  let clock = 0;
  let quality: QualityName = 'medium';
  let post: PostPipeline | null = null;
  /** Bumped on every quality change so a chain that finishes loading late is dropped. */
  let postToken = 0;
  let postReady: Promise<void> = Promise.resolve();
  /**
   * Builds the post path for a preset. High's chain is a dynamic `import()`: until it arrives
   * the frame is drawn through Medium's combined pass, then the chain replaces it.
   */
  function setPost(wanted: PostQuality | null): void {
    const token = ++postToken;
    if (!wanted) {
      applyPost(null, null);
      postReady = Promise.resolve();
      return;
    }
    if (wanted.chain === 'combined') {
      applyPost(createPostPipeline(renderer, wanted.samples), wanted);
      postReady = Promise.resolve();
      return;
    }
    applyPost(createPostPipeline(renderer, 2), wanted);
    postReady = import('./post/highChain').then((module) => {
      if (token !== postToken) return;
      applyPost(module.createHighChain(renderer, wanted.samples, scene, camera.camera), wanted);
      resize(viewportWidth, viewportHeight);
    });
  }
  setPost(QUALITY_PRESETS[quality].post);
  applyShadow(QUALITY_PRESETS[quality].shadow?.size ?? null);
  decor.setQuality(QUALITY_PRESETS[quality].decor);
  fx.setBudget(QUALITY_PRESETS[quality].particles);
  let pixelRatioCap: number | undefined;
  const view = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, pixelsPerMetre: 1 };

  function resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    viewportWidth = w;
    viewportHeight = h;
    renderer.setPixelRatio(
      effectivePixelRatio(window.devicePixelRatio, QUALITY_PRESETS[quality], pixelRatioCap),
    );
    renderer.setSize(w, h, false);
    post?.resize();
    camera.setViewport(w, h);
  }

  const observer = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (rect) resize(rect.width, rect.height);
  });
  observer.observe(container);
  units.setLodThresholds(QUALITY_PRESETS[quality].lod);
  resize(container.clientWidth, container.clientHeight);
  camera.setWidth(camera.zoomStops().Theatre);

  // Counts cover the whole frame, scene pass and post pass, so reset by hand once per frame.
  renderer.info.autoReset = false;
  const info = renderer.info;
  const frameStats = { calls: 0, triangles: 0 };

  return {
    camera,
    terrain,
    units,
    selection,
    orders,
    decor,
    structures,
    fx,
    look,
    setTime: (seconds) => {
      clock = seconds;
      look.setTime(seconds);
    },
    post: () => post?.settings ?? null,
    postPasses: () => post?.passes ?? 0,
    loadModels: (url) => loadUnitModels(units, url),
    postMismatchedFrames: () => post?.mismatchedFrames ?? 0,
    postReady: () => postReady,
    render() {
      const halfW = camera.width / 2;
      const halfD = camera.groundDepth / 2;
      view.minX = camera.centreX - halfW;
      view.maxX = camera.centreX + halfW;
      view.minZ = camera.centreZ - halfD;
      view.maxZ = camera.centreZ + halfD;
      view.pixelsPerMetre = viewportWidth / camera.width;
      units.setView(view);
      selection.setPixelsPerMetre(view.pixelsPerMetre);
      decor.setView(view);
      fx.update(view, clock, units.squads);
      info.reset();
      if (shadow) {
        if (units.hasShadowCasters()) shadow.render(scene, view);
        else shadow.idle();
      }
      if (post) post.render(scene, camera.camera);
      else renderer.render(scene, camera.camera);
      // The post pass is one full-screen triangle and is counted apart (`post`), so the scene
      // budgets (terrain, soldiers) read the same on every preset.
      frameStats.calls = info.render.calls - (post?.overhead.calls ?? 0);
      frameStats.triangles = info.render.triangles - (post?.overhead.triangles ?? 0);
    },
    stats: () => frameStats,
    setQuality(name, cap) {
      quality = name;
      pixelRatioCap = cap;
      units.setLodThresholds(QUALITY_PRESETS[name].lod);
      look.setLowPath(name === 'low');
      setPost(QUALITY_PRESETS[name].post);
      applyShadow(QUALITY_PRESETS[name].shadow?.size ?? null);
      decor.setQuality(QUALITY_PRESETS[name].decor);
      fx.setBudget(QUALITY_PRESETS[name].particles);
      resize(viewportWidth, viewportHeight);
    },
    info() {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : null;
      return {
        pixelRatio: renderer.getPixelRatio(),
        drawingBufferWidth: gl.drawingBufferWidth,
        drawingBufferHeight: gl.drawingBufferHeight,
        gpu,
        quality,
        lightBakeMs,
      };
    },
    dispose() {
      observer.disconnect();
      shadow?.dispose();
      post?.dispose();
      units.dispose();
      selection.dispose();
      orders.dispose();
      decor.dispose();
      structures.dispose();
      fx.particles.dispose();
      look.dispose();
      terrain.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
