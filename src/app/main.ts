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
});

function frame(now: number): void {
  meter(now);
  stage.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
