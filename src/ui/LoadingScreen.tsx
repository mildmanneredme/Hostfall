import { menuOpen, resumeActions, resumeState, simStats } from './state';

/**
 * Shown between choosing Start and the first snapshot from the sim worker. When a saved match is
 * being rebuilt it shows how far that has got, or says it cannot be resumed.
 */
export function LoadingScreen() {
  const resume = resumeState.value;
  if (menuOpen.value || (simStats.value.tick > 0 && !resume) || simStats.value.winner >= 0)
    return null;
  return (
    <div class="menu" data-testid="loading" role="status">
      <div class="menu-panel hf-panel">
        <h1 class="menu-title">Hostfall</h1>
        {resume?.failed ? (
          <>
            <div class="menu-sub" data-testid="resume-failed">
              This saved match was made by another version of the game and cannot be resumed.
            </div>
            <button
              type="button"
              class="hf-button menu-start"
              data-testid="resume-discard"
              onClick={() => resumeActions.discard()}
            >
              Main menu
            </button>
          </>
        ) : resume ? (
          <div class="menu-sub" data-testid="resume-progress">
            Resuming your match… {Math.round(resume.fraction * 100)}%
          </div>
        ) : (
          <div class="menu-sub">Loading the battlefield…</div>
        )}
      </div>
    </div>
  );
}
