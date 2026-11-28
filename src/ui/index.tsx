import { render } from 'preact';
import { FpsCounter } from './FpsCounter';
import { debugStats, fps, frameMs, simStats } from './state';

export { debugStats, fps, frameMs, simStats };

/** Mounts the HUD overlay into `root` and returns an unmount function. */
export function mountOverlay(root: HTMLElement): () => void {
  render(<FpsCounter />, root);
  return () => render(null, root);
}
