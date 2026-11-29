import { render } from 'preact';
import { FpsCounter } from './FpsCounter';
import { LoadingScreen } from './LoadingScreen';
import { MainMenu } from './MainMenu';
import { MatchResult } from './MatchResult';
import { OverlapChooser } from './OverlapChooser';
import { Hud } from './hud/Hud';
import { ReplayBadge } from './ReplayBadge';
import { UpdatePrompt, updateActions } from './UpdatePrompt';
import { abilityActions } from './hud/abilityState';
import { minimapCanvas, selectedSquadInfo } from './hud/hudState';
import { localSeat, productionActions, selectedStructure, twoSeats } from './hud/productionState';
import { TouchControls } from './TouchControls';
import {
  chooserActions,
  debugStats,
  matchFinal,
  fps,
  frameMs,
  fullscreenActions,
  fullscreenAvailable,
  accessibilityActions,
  accessibilitySettings,
  graphicsActions,
  graphicsSettings,
  hudActions,
  hudModes,
  hudSelection,
  hudSettings,
  menuOpen,
  overlapChooser,
  economyState,
  squadAbilities,
  replayState,
  resumeActions,
  resumeState,
  savedMatch,
  savedReplays,
  simStats,
  type ChooserSquad,
  type HudModes,
} from './state';

export {
  updateActions,
  abilityActions,
  localSeat,
  minimapCanvas,
  productionActions,
  selectedSquadInfo,
  selectedStructure,
  twoSeats,
};
export type { AbilityName, SquadInfo } from './hud/hudState';
export type { ProductionOption, StructureInfo } from './hud/productionState';
export {
  matchFinal,
  menuOpen,
  chooserActions,
  debugStats,
  fps,
  frameMs,
  fullscreenActions,
  fullscreenAvailable,
  accessibilityActions,
  accessibilitySettings,
  graphicsActions,
  graphicsSettings,
  hudActions,
  hudModes,
  hudSelection,
  hudSettings,
  overlapChooser,
  economyState,
  squadAbilities,
  replayState,
  resumeActions,
  resumeState,
  savedMatch,
  savedReplays,
  simStats,
  type ChooserSquad,
  type HudModes,
};

/** Mounts the HUD overlay into `root` and returns an unmount function. */
export function mountOverlay(root: HTMLElement): () => void {
  // Debug hook so e2e can drive the HUD signals without app/ wiring.
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { hostfallHud?: unknown }).hostfallHud = {
      selectedSquadInfo,
      minimapCanvas,
      selectedStructure,
      productionActions,
      localSeat,
      twoSeats,
      economyState,
      squadAbilities,
      abilityActions,
    };
  }
  render(
    <>
      <FpsCounter />
      <OverlapChooser />
      <Hud />
      <ReplayBadge />
      <UpdatePrompt />
      <MatchResult />
      <TouchControls />
      <MainMenu />
      <LoadingScreen />
    </>,
    root,
  );
  return () => render(null, root);
}
