import { economyState } from '../state';
import { formatFlux, localSeat, productionActions, twoSeats } from './productionState';

/**
 * Flux and Command Points of the local player (sandbox scenario), top centre, with a seat switch
 * when one device commands both seats. Hidden where the economy is not running.
 */
export function ResourceBar() {
  const eco = economyState.value;
  const p = localSeat.value;
  const flux = eco.flux[p];
  if (flux === undefined) return null;
  const used = eco.cpUsed[p] ?? 0;
  const cap = eco.cpCap[p] ?? 0;
  const full = cap > 0 && used >= cap;
  return (
    <div class="hf-panel hf-resource-bar" data-testid="resource-bar">
      <span class="hf-label">Flux</span>
      <span class="hf-num" data-testid="flux">
        {formatFlux(flux)}
      </span>
      <span class="hf-label">CP</span>
      <span class={`hf-num${full ? ' hf-resource-full' : ''}`} data-testid="cp">
        {used}/{cap}
      </span>
      {twoSeats.value && (
        <button
          type="button"
          class="hf-button hf-seat-button"
          data-testid="seat-switch"
          aria-label={`Commanding seat ${p + 1}. Switch seat`}
          onClick={() => productionActions.seat(p === 0 ? 1 : 0)}
        >
          Seat {p + 1}
        </button>
      )}
    </div>
  );
}
