import { simStats } from './state';

/** Result banner shown when a battle ends: victory, defeat or a draw, and a way to play again. */
export function MatchResult() {
  const w = simStats.value.winner;
  if (w < 0) return null;
  const text = w === 0 ? 'Victory' : w === 1 ? 'Defeat' : 'Draw';
  return (
    <div class="match-result hf-panel" data-testid="match-result" role="alert">
      <div class="match-result-title" data-testid="match-result-title">
        {text}
      </div>
      <button
        type="button"
        class="hf-button match-result-button"
        data-testid="match-again"
        onClick={() => location.reload()}
      >
        Play again
      </button>
      <a class="hf-button match-result-button" data-testid="match-menu" href={location.pathname}>
        Main menu
      </a>
    </div>
  );
}
