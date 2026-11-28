import { chooserActions, overlapChooser } from './state';

/** Button size and the fan-out radius, CSS px. Buttons meet the 44 px touch minimum. */
const BUTTON = 48;
const RADIUS = 64;

/**
 * Overlap chooser (docs/05 section 3): when a tap lands on several squads at once, they fan out
 * as big buttons around the tap rather than the game guessing. Tapping the backdrop dismisses it.
 */
export function OverlapChooser() {
  const squads = overlapChooser.value;
  if (squads === null) return null;
  let cx = 0;
  let cy = 0;
  for (const s of squads) {
    cx += s.x;
    cy += s.y;
  }
  cx /= squads.length;
  cy /= squads.length;
  // Keep the whole fan on screen.
  const pad = RADIUS + BUTTON / 2;
  cx = Math.min(Math.max(cx, pad), Math.max(pad, window.innerWidth - pad));
  cy = Math.min(Math.max(cy, pad), Math.max(pad, window.innerHeight - pad));
  return (
    <div
      class="chooser-backdrop"
      data-testid="overlap-chooser"
      onPointerDown={chooserActions.dismiss}
    >
      {squads.map((s, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / squads.length;
        const left = cx + Math.cos(angle) * RADIUS - BUTTON / 2;
        const top = cy + Math.sin(angle) * RADIUS - BUTTON / 2;
        return (
          <button
            key={s.id}
            type="button"
            class="chooser-button"
            style={{
              left: `${left}px`,
              top: `${top}px`,
              width: `${BUTTON}px`,
              height: `${BUTTON}px`,
            }}
            aria-label={`Select squad ${s.id}, ${s.count} soldiers`}
            data-squad={s.id}
            onPointerDown={(e: Event) => e.stopPropagation()}
            onClick={() => chooserActions.choose(s.id)}
          >
            <span class="chooser-id">{s.id}</span>
            <span class="chooser-count">{s.count}</span>
          </button>
        );
      })}
    </div>
  );
}
