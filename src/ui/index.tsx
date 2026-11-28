import { render } from 'preact';
import { FpsCounter } from './FpsCounter';
import { OverlapChooser } from './OverlapChooser';
import {
  chooserActions,
  debugStats,
  fps,
  frameMs,
  overlapChooser,
  simStats,
  type ChooserSquad,
} from './state';

export { chooserActions, debugStats, fps, frameMs, overlapChooser, simStats, type ChooserSquad };

/** Mounts the HUD overlay into `root` and returns an unmount function. */
export function mountOverlay(root: HTMLElement): () => void {
  render(
    <>
      <FpsCounter />
      <OverlapChooser />
    </>,
    root,
  );
  return () => render(null, root);
}
