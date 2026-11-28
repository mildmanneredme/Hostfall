import { fps } from './state';

export function FpsCounter() {
  return (
    <div class="fps-counter" aria-label="Frames per second">
      {fps.value} FPS
    </div>
  );
}
