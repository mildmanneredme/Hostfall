import { economyState, matchFinal, simStats } from './state';
import { resultTitle } from './matchStats';
import { localSeat } from './hud/productionState';

/**
 * Result screen shown when a match ends: the outcome, a few statistics (game time, army size and
 * Flux in hand for both sides), a rematch with the same settings and a way back to the menu.
 */
export function MatchResult() {
  const w = simStats.value.winner;
  if (w < 0) return null;
  const s = matchFinal.value;
  if (s === null) return null;
  return (
    <div class="match-result hf-panel" data-testid="match-result" role="alert">
      <div class="match-result-title" data-testid="match-result-title">
        {resultTitle(w, localSeat.value)}
      </div>
      {economyState.value.cpUsed.length > 0 && (
        <table class="match-stats" data-testid="match-stats">
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">You</th>
              <th scope="col">Enemy</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Army (Command Points)</th>
              <td>{s.army[0]}</td>
              <td>{s.army[1]}</td>
            </tr>
            <tr>
              <th scope="row">Flux in hand</th>
              <td>{s.flux[0]}</td>
              <td>{s.flux[1]}</td>
            </tr>
          </tbody>
        </table>
      )}
      <div class="match-time" data-testid="match-time">
        Game time {s.time}
      </div>
      <button
        type="button"
        class="hf-button match-result-button"
        data-testid="match-again"
        onClick={() => location.reload()}
      >
        Rematch
      </button>
      <a class="hf-button match-result-button" data-testid="match-menu" href={location.pathname}>
        Main menu
      </a>
    </div>
  );
}
