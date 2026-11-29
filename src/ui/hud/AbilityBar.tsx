import { abilityActions, selectedAbilityButtons } from './abilityState';

/**
 * Ability buttons for the selected squads (Brace, Volley, Pack or Deploy). Every button is at least
 * 44 px and shows its state as text and `aria-pressed`, so nothing relies on hover or colour alone.
 */
export function AbilityBar() {
  const buttons = selectedAbilityButtons.value;
  if (buttons.length === 0) return null;
  return (
    <div class="hf-ability-bar" data-testid="ability-bar" role="group" aria-label="Squad abilities">
      {buttons.map((b) => (
        <button
          key={b.slot}
          type="button"
          class="hf-button hf-ability"
          data-testid="ability-button"
          data-slot={b.slot}
          aria-pressed={b.pressed === null ? undefined : b.pressed}
          disabled={!b.enabled}
          onClick={() => abilityActions.use(b.slot)}
        >
          {b.label}
        </button>
      ))}
    </div>
  );
}
