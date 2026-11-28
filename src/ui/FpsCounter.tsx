import { debugStats, fps, frameMs } from './state';

export function FpsCounter() {
  const d = debugStats.value;
  return (
    <div class="fps-counter" aria-label="Render statistics">
      <div data-testid="fps">
        {fps.value} FPS · {frameMs.value.toFixed(1)} ms
      </div>
      <div class="debug-line" data-testid="debug-stats">
        {d.soldiers} soldiers · {d.drawCalls} calls · {Math.round(d.triangles / 1000)}k tris
      </div>
      <div class="debug-line" data-testid="debug-lod">
        L{d.lod} · {d.drawn} drawn
      </div>
      <div class="debug-line" data-testid="debug-writes">
        {d.snapshotWrites} instance writes ({d.writesPerSecond.toFixed(1)}/s)
      </div>
    </div>
  );
}
