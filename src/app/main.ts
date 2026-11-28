import {
  createSnapshotBuffer,
  MAX_SOLDIERS,
  SnapshotReader,
  SnapshotWriter,
} from '../sim/snapshot';
import { createStage } from '../render/stage';
import { debugStats, fps, frameMs, mountOverlay } from '../ui';
import './style.css';
import { createFpsMeter } from './fps';
import { createPlaceholderMover } from './placeholderMover';

const params = new URLSearchParams(location.search);

const stageRoot = document.getElementById('stage');
const overlayRoot = document.getElementById('overlay');
if (!stageRoot || !overlayRoot) throw new Error('Missing #stage or #overlay in index.html');

const stage = createStage(stageRoot);
mountOverlay(overlayRoot);

// Throwaway mover standing in for the sim worker until M2: same snapshot format, 10 Hz.
const requested = Number(params.get('n') ?? 10_000);
const soldierTarget = Math.min(
  MAX_SOLDIERS,
  Math.max(0, Number.isFinite(requested) ? requested : 0),
);
const mover = createPlaceholderMover(soldierTarget, stage.terrain.size);
const buffers = [createSnapshotBuffer(), createSnapshotBuffer()] as const;
const writers = [new SnapshotWriter(buffers[0]), new SnapshotWriter(buffers[1])] as const;
const readers = [new SnapshotReader(buffers[0]), new SnapshotReader(buffers[1])] as const;

const TICK_MS = 100;
let tick = 0;
let lastSnapshotAt = 0;

let paused = false;

function pushSnapshot(): void {
  const slot = tick & 1;
  mover.write(writers[slot]!, tick);
  const reader = readers[slot]!;
  reader.refresh();
  stage.units.applySnapshot(reader, performance.now() / 1000);
  tick++;
}

let lastWrites = 0;
let lastReport = 0;
const meter = createFpsMeter((value, ms) => {
  fps.value = value;
  frameMs.value = ms;
  const now = performance.now();
  const { calls, triangles } = stage.stats();
  const writes = stage.units.stats.snapshotWrites;
  const rate = lastReport > 0 ? ((writes - lastWrites) * 1000) / (now - lastReport) : 0;
  lastWrites = writes;
  lastReport = now;
  debugStats.value = {
    soldiers: stage.units.stats.soldiers,
    snapshotWrites: writes,
    writesPerSecond: rate,
    drawCalls: calls,
    triangles,
    drawn: stage.units.stats.drawn,
    lod: stage.units.stats.lod,
  };
  // Read by the e2e render-budget check; cheap and only twice a second.
  stageRoot.dataset['drawCalls'] = String(calls);
  stageRoot.dataset['triangles'] = String(triangles);
});

// `?debug` exposes the camera for tests and manual poking from the console.
if (params.has('debug')) {
  (window as unknown as { hostfall: unknown }).hostfall = {
    camera: stage.camera,
    stage,
    // Lets tests prove buffers change only when a snapshot is applied, whatever the frame rate.
    pause: () => {
      paused = true;
    },
    step: () => pushSnapshot(),
  };
}

function frame(now: number): void {
  if (paused) {
    // Snapshots stop; frames keep drawing from the last two.
  } else if (lastSnapshotAt === 0) {
    lastSnapshotAt = now;
    pushSnapshot();
  } else if (now - lastSnapshotAt >= TICK_MS) {
    // Fixed 10 Hz cadence; after a long stall (hidden tab) restart from now.
    lastSnapshotAt = now - lastSnapshotAt > 3 * TICK_MS ? now : lastSnapshotAt + TICK_MS;
    pushSnapshot();
  }
  stage.units.setFrame((now - lastSnapshotAt) / TICK_MS, now / 1000);
  stage.setTime(now / 1000);
  meter(now);
  stage.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
