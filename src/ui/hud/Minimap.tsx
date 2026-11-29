import { minimapCanvas } from './hudState';

/**
 * Minimap frame: the brass-edged panel and a slot for the canvas. It draws nothing and handles
 * no input; the camera wiring owner draws into `minimapCanvas` and attaches its own pointer
 * handling (as an Intent, not a mouse or touch event). The frame itself is not interactive.
 */
export function Minimap() {
  return (
    <div class="hf-panel hf-minimap" data-testid="minimap" aria-label="Minimap" role="img">
      <canvas
        class="hf-minimap-canvas"
        data-testid="minimap-canvas"
        ref={(el: HTMLCanvasElement | null) => {
          if (minimapCanvas.peek() !== el) minimapCanvas.value = el;
        }}
      />
    </div>
  );
}
