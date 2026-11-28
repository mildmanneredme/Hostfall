import { createStage } from '../render/stage';
import { fps, mountOverlay } from '../ui';
import './style.css';
import { createFpsMeter } from './fps';

const stageRoot = document.getElementById('stage');
const overlayRoot = document.getElementById('overlay');
if (!stageRoot || !overlayRoot) throw new Error('Missing #stage or #overlay in index.html');

const stage = createStage(stageRoot);
mountOverlay(overlayRoot);

const meter = createFpsMeter((value) => {
  fps.value = value;
  // Read by the e2e render-budget check; cheap and only twice a second.
  const { calls, triangles } = stage.stats();
  stageRoot.dataset['drawCalls'] = String(calls);
  stageRoot.dataset['triangles'] = String(triangles);
});

// `?debug` exposes the camera for tests and manual poking from the console.
if (new URLSearchParams(location.search).has('debug')) {
  (window as unknown as { hostfall: unknown }).hostfall = { camera: stage.camera, stage };
}

function frame(now: number): void {
  meter(now);
  stage.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
