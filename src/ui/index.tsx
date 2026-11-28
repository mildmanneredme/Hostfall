import { render } from 'preact';
import { FpsCounter } from './FpsCounter';
import { MatchResult } from './MatchResult';
import { OverlapChooser } from './OverlapChooser';
import { TouchControls } from './TouchControls';
import {
  chooserActions,
  debugStats,
  fps,
  frameMs,
  hudActions,
  hudModes,
  hudSelection,
  hudSettings,
  overlapChooser,
  simStats,
  type ChooserSquad,
  type HudModes,
} from './state';

export {
  chooserActions,
  debugStats,
  fps,
  frameMs,
  hudActions,
  hudModes,
  hudSelection,
  hudSettings,
  overlapChooser,
  simStats,
  type ChooserSquad,
  type HudModes,
};

/** Mounts the HUD overlay into `root` and returns an unmount function. */
export function mountOverlay(root: HTMLElement): () => void {
  render(
    <>
      <FpsCounter />
      <OverlapChooser />
      <MatchResult />
      <TouchControls />
    </>,
    root,
  );
  return () => render(null, root);
}
