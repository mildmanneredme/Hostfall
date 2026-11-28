import type { SimBridge } from '../app/simBridge';
import type { Stage } from '../render/stage';
import { createSnapshotBuffer, SnapshotReader, SnapshotWriter } from '../sim/snapshot';
import type { BenchParams } from './params';
import type { BenchScene } from './scenes';
import { Running, Samples, type Distribution } from './stats';

const TICK_MS = 100;
/** Samples kept per run: an hour at 240 Hz would not fit, but `seconds` is capped well below. */
const MAX_FRAMES = 200_000;

export interface BenchResult {
  readonly version: 1;
  readonly startedAt: string;
  readonly params: {
    readonly scene: string;
    readonly requestedSoldiers: number;
    readonly soldiers: number;
    readonly quality: string;
    readonly seconds: number;
    readonly warmup: number;
    readonly dprCap: number | null;
    readonly zoom: string;
    readonly lod: number | null;
  };
  readonly environment: {
    readonly userAgent: string;
    readonly devicePixelRatio: number;
    readonly pixelRatioUsed: number;
    readonly viewport: { readonly width: number; readonly height: number };
    readonly drawingBuffer: { readonly width: number; readonly height: number };
    readonly gpu: string | null;
    readonly hardwareConcurrency: number;
    readonly deviceMemoryGB: number | null;
  };
  readonly measured: {
    readonly seconds: number;
    readonly frames: number;
    readonly fps: number;
    /** Time between animation frames, ms. Includes waiting for vsync. */
    readonly frameMs: Distribution;
    /** Main-thread time to update and submit a frame, ms. Does not include GPU time. */
    readonly cpuMs: Distribution;
    /** Main-thread milliseconds per snapshot: scene write plus upload, or (worker scenes) the upload alone. */
    readonly snapshotMs: { readonly count: number; readonly mean: number; readonly max: number };
    readonly drawCalls: { readonly mean: number; readonly max: number };
    readonly triangles: { readonly mean: number; readonly max: number };
    readonly drawnSoldiers: { readonly mean: number; readonly max: number };
    readonly lodFrames: readonly [number, number, number, number];
    readonly heapMB: { readonly start: number; readonly end: number } | null;
    /** Worker sim timings, for scenes that run on the worker (`march`); null otherwise. */
    readonly sim: {
      readonly snapshots: number;
      /** Worker milliseconds per tick: the mean of the 1 s windows and the worst tick seen. */
      readonly tickMs: { readonly mean: number; readonly max: number };
      /** Worker milliseconds to write one snapshot. */
      readonly writeMs: { readonly mean: number; readonly max: number };
    } | null;
  };
  /** Honest limits of this number: set by the runner, read by whoever attaches the file. */
  readonly notes: readonly string[];
}

export interface BenchProgress {
  readonly phase: 'warmup' | 'running';
  readonly elapsed: number;
  readonly total: number;
  readonly fps: number;
}

export interface BenchHandle {
  /** Resolves with the result when the run ends. */
  readonly done: Promise<BenchResult>;
  cancel(): void;
}

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number };
}

function heapMB(): number | null {
  const bytes = (performance as PerformanceWithMemory).memory?.usedJSHeapSize;
  return bytes === undefined ? null : bytes / (1024 * 1024);
}

/**
 * Runs `scene` for `warmup + seconds` on `stage` and measures the measured part. Mirrors the
 * game loop (10 Hz snapshots, shader-side interpolation) so the numbers describe the game.
 */
export function startBench(
  params: BenchParams,
  scene: BenchScene,
  stage: Stage,
  onProgress: (progress: BenchProgress) => void,
  feed?: SimBridge,
): BenchHandle {
  const buffers = [createSnapshotBuffer(), createSnapshotBuffer()] as const;
  const writers = [new SnapshotWriter(buffers[0]), new SnapshotWriter(buffers[1])] as const;
  const readers = [new SnapshotReader(buffers[0]), new SnapshotReader(buffers[1])] as const;

  const frameMs = new Samples(MAX_FRAMES);
  const cpuMs = new Samples(MAX_FRAMES);
  const snapshotMs = new Running();
  const simTickMean = new Running();
  let simTickMax = 0;
  const simWriteMs = new Running();
  const calls = new Running();
  const triangles = new Running();
  const drawn = new Running();
  const lodFrames: [number, number, number, number] = [0, 0, 0, 0];

  let tick = 0;
  let lastSnapshotAt = 0;
  let gotSnapshot = false; // worker scenes: the first snapshot has arrived
  let startedAt = 0; // first frame time
  let measureFrom = 0; // time the measured part began
  let lastFrame = 0;
  let heapStart: number | null = null;
  let heapTried = false;
  let measuredFrames = 0;
  let cancelled = false;
  let lastProgress = 0;
  let fpsWindowStart = 0;
  let fpsWindowFrames = 0;
  let fpsShown = 0;
  const startedIso = new Date().toISOString();

  let resolve!: (result: BenchResult) => void;
  const done = new Promise<BenchResult>((r) => (resolve = r));

  function pushSnapshot(now: number, measuring: boolean): void {
    const t0 = performance.now();
    const slot = tick & 1;
    scene.write(writers[slot]!, tick);
    const reader = readers[slot]!;
    reader.refresh();
    stage.units.applySnapshot(reader, params.time ?? now / 1000);
    tick++;
    if (measuring) snapshotMs.push(performance.now() - t0);
  }

  // Worker scenes: snapshots arrive on their own schedule; apply each as it comes.
  feed?.onSnapshot((reader, ui) => {
    const now = performance.now();
    const t0 = now;
    stage.units.applySnapshot(reader, now / 1000);
    lastSnapshotAt = now;
    gotSnapshot = true;
    if (startedAt !== 0 && now >= measureFrom && !cancelled) {
      snapshotMs.push(performance.now() - t0);
      simTickMean.push(ui.tickMsMean);
      if (ui.tickMsMax > simTickMax) simTickMax = ui.tickMsMax;
      simWriteMs.push(ui.writeMs);
    }
  });

  function finish(now: number): void {
    const info = stage.info();
    const seconds = (now - measureFrom) / 1000;
    const dist = (s: Samples) => s.summarize();
    const notes = [
      'Frame times come from this browser and GPU only; headless or software GL numbers are not representative.',
      'cpuMs is main-thread time to update and submit a frame; it excludes GPU time.',
      feed
        ? 'sim.tickMs and sim.writeMs are measured inside the worker; snapshotMs is the main-thread upload only.'
        : 'snapshotMs stands in for the sim tick: scripted scenes run on the main thread, not the worker sim.',
    ];
    if (frameMs.dropped > 0)
      notes.push(`${frameMs.dropped} frame samples were dropped (run too long).`);
    resolve({
      version: 1,
      startedAt: startedIso,
      params: {
        scene: params.scene,
        requestedSoldiers: params.soldiers,
        soldiers: scene.soldiers,
        quality: params.quality,
        seconds: params.seconds,
        warmup: params.warmup,
        dprCap: params.dpr ?? null,
        zoom: params.zoom,
        lod: params.lod ?? null,
      },
      environment: {
        userAgent: navigator.userAgent,
        devicePixelRatio: window.devicePixelRatio,
        pixelRatioUsed: info.pixelRatio,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        drawingBuffer: { width: info.drawingBufferWidth, height: info.drawingBufferHeight },
        gpu: info.gpu,
        hardwareConcurrency: navigator.hardwareConcurrency,
        deviceMemoryGB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
      },
      measured: {
        seconds,
        frames: measuredFrames,
        fps: seconds > 0 ? measuredFrames / seconds : 0,
        frameMs: dist(frameMs),
        cpuMs: dist(cpuMs),
        snapshotMs: { count: snapshotMs.count, mean: snapshotMs.mean, max: snapshotMs.max },
        drawCalls: { mean: calls.mean, max: calls.max },
        triangles: { mean: triangles.mean, max: triangles.max },
        drawnSoldiers: { mean: drawn.mean, max: drawn.max },
        lodFrames,
        heapMB: heapStart === null ? null : { start: heapStart, end: heapMB() ?? heapStart },
        sim: feed
          ? {
              snapshots: simWriteMs.count,
              tickMs: { mean: simTickMean.mean, max: simTickMax },
              writeMs: { mean: simWriteMs.mean, max: simWriteMs.max },
            }
          : null,
      },
      notes,
    });
  }

  function frame(now: number): void {
    if (cancelled) return;
    if (startedAt === 0) {
      startedAt = now;
      lastFrame = now;
      fpsWindowStart = now;
      measureFrom = now + params.warmup * 1000;
    }
    // A worker scene warms up until its first snapshot (a loaded runner can start the worker
    // late), for at most 30 s so a dead worker still ends the run.
    if (feed && !gotSnapshot && now < startedAt + 30_000) {
      measureFrom = now + params.warmup * 1000;
    }
    const sinceStart = (now - startedAt) / 1000;
    const measuring = now >= measureFrom;
    const elapsedMeasured = measuring ? (now - measureFrom) / 1000 : 0;
    if (measuring && !heapTried) {
      heapTried = true;
      heapStart = heapMB();
    }

    if (feed) {
      // Snapshots come from the worker; nothing to pace here.
    } else if (lastSnapshotAt === 0) {
      lastSnapshotAt = now;
      pushSnapshot(now, false);
    } else if (now - lastSnapshotAt >= TICK_MS) {
      lastSnapshotAt = now - lastSnapshotAt > 3 * TICK_MS ? now : lastSnapshotAt + TICK_MS;
      pushSnapshot(now, measuring);
    }

    const cpuStart = performance.now();
    scene.camera(measuring ? elapsedMeasured : 0, params.seconds, stage.camera);
    stage.units.setFrame(
      params.time !== undefined || lastSnapshotAt === 0 ? 0 : (now - lastSnapshotAt) / TICK_MS,
      params.time ?? now / 1000,
    );
    stage.setTime(params.time ?? now / 1000);
    stage.render();
    const cpu = performance.now() - cpuStart;

    if (measuring) {
      frameMs.push(now - lastFrame);
      cpuMs.push(cpu);
      const { calls: c, triangles: t } = stage.stats();
      calls.push(c);
      triangles.push(t);
      drawn.push(stage.units.stats.drawn);
      lodFrames[stage.units.stats.lod]++;
      measuredFrames++;
    }
    lastFrame = now;

    fpsWindowFrames++;
    if (now - fpsWindowStart >= 500) {
      fpsShown = Math.round((fpsWindowFrames * 1000) / (now - fpsWindowStart));
      fpsWindowStart = now;
      fpsWindowFrames = 0;
    }
    if (now - lastProgress >= 250) {
      lastProgress = now;
      onProgress({
        phase: measuring ? 'running' : 'warmup',
        elapsed: measuring ? elapsedMeasured : sinceStart,
        total: measuring ? params.seconds : params.warmup,
        fps: fpsShown,
      });
    }

    if (measuring && elapsedMeasured >= params.seconds) {
      finish(now);
      return;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    done,
    cancel() {
      cancelled = true;
    },
  };
}
