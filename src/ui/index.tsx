import { render } from 'preact';
import { FpsCounter } from './FpsCounter';
import { OverlapChooser } from './OverlapChooser';
import { Hud } from './hud/Hud';
import { minimapCanvas, selectedSquadInfo } from './hud/hudState';
import {
  chooserActions,
  debugStats,
  fps,
  frameMs,
  overlapChooser,
  simStats,
  type ChooserSquad,
} from './state';

export { minimapCanvas, selectedSquadInfo };
export type { SquadInfo } from './hud/hudState';
export { chooserActions, debugStats, fps, frameMs, overlapChooser, simStats, type ChooserSquad };

/** Mounts the HUD overlay into `root` and returns an unmount function. */
export function mountOverlay(root: HTMLElement): () => void {
  // Debug hook so e2e can drive the HUD signals without app/ wiring.
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { hostfallHud?: unknown }).hostfallHud = {
      selectedSquadInfo,
      minimapCanvas,
    };
  }
  render(
    <>
      <FpsCounter />
      <OverlapChooser />
      <Hud />
    </>,
    root,
  );
  return () => render(null, root);
}
