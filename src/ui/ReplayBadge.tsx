import { replayState } from './state';

/**
 * Shown while a saved match plays back: it says this is a replay, and, if the state has stopped
 * matching the recording, that the replay was made by another version of the game.
 */
export function ReplayBadge() {
  const state = replayState.value;
  if (state === 'off') return null;
  return (
    <div class="replay-badge hf-panel" data-testid="replay-badge" role="status">
      <strong>Replay</strong>
      {state === 'drifted' && (
        <span data-testid="replay-drifted">
          {' '}
          This match was recorded on an older version of the game, so it no longer plays out the
          same.
        </span>
      )}
    </div>
  );
}
