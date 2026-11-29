import { render } from 'preact';
import { FpsCounter } from './FpsCounter';
import { MainMenu } from './MainMenu';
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
  menuOpen,
  overlapChooser,
  simStats,
  type ChooserSquad,
  type HudModes,
} from './state';

export {
  menuOpen,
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
      <MainMenu />
    </>,
    root,
  );
  return () => render(null, root);
}
