import { debugStats, fps, frameMs, simStats } from './state';

/** `?debug` shows the full statistics block; players get a single small FPS chip. */
const DEBUG = new URLSearchParams(location.search).has('debug');

export function FpsCounter() {
  if (!DEBUG) {
    return (
      <div class="fps-counter fps-chip hf-panel" aria-label="Frames per second">
        <div data-testid="fps">{fps.value} FPS</div>
      </div>
    );
  }
  const d = debugStats.value;
  const s = simStats.value;
  return (
    <div class="fps-counter hf-panel" aria-label="Render statistics">
      <div data-testid="fps">
        {fps.value} FPS · {frameMs.value.toFixed(1)} ms
      </div>
      <div class="debug-line" data-testid="debug-stats">
        {d.soldiers} soldiers · {d.drawCalls} calls · {Math.round(d.triangles / 1000)}k tris
      </div>
      <div class="debug-line" data-testid="debug-lod">
        L{d.lod} · {d.drawn} drawn
      </div>
      <div class="debug-line" data-testid="debug-sim">
        tick {s.tick} · sim {s.tickMsMean.toFixed(2)} ms (max {s.tickMsMax.toFixed(1)}) · write{' '}
        {s.writeMs.toFixed(1)} ms · x{s.speed}
        {s.paused ? ' · paused' : ''}
      </div>
      <div class="debug-line" data-testid="debug-systems">
        {s.systems}
      </div>
      <div class="debug-line" data-testid="debug-writes">
        {d.snapshotWrites} instance writes ({d.writesPerSecond.toFixed(1)}/s)
      </div>
    </div>
  );
}
