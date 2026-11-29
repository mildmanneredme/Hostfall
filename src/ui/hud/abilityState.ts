import { computed } from '@preact/signals';
import { AbilityBit } from '../../sim/snapshot';
import { squadAbilities } from '../state';
import { selectedSquadInfo, type AbilityName, type SquadInfo } from './hudState';
import { selectedStructure } from './productionState';

/** One ability button as the bar draws it. */
export interface AbilityButton {
  /** Slot sent with the `ability` intent (0 or 1). */
  readonly slot: 0 | 1;
  readonly label: string;
  /** Toggle state for `aria-pressed`, or null when the ability is not a toggle. */
  readonly pressed: boolean | null;
  readonly enabled: boolean;
}

/** What a press does. Set by app/ to `input.emit({ type: 'ability', id: slot })`. */
export const abilityActions: { use(slot: 0 | 1): void } = {
  use: () => undefined,
};

/** `AbilityBit` flags of one squad out of the flat (squad id, flags) pairs, or 0. */
function flagsOf(pairs: readonly number[], id: number): number {
  for (let i = 0; i + 1 < pairs.length; i += 2) if (pairs[i] === id) return pairs[i + 1] as number;
  return 0;
}

/**
 * The buttons for the selected squads: one per slot that any selected squad has. The sim resolves
 * a slot per squad's unit type, so a mixed selection works; a slot whose squads disagree on the
 * ability gets a plain "Ability" button. The pairs also carry enemy squads: only the selected ones
 * are read.
 */
export function abilityButtons(
  squads: readonly SquadInfo[],
  pairs: readonly number[],
): readonly AbilityButton[] {
  const out: AbilityButton[] = [];
  for (const slot of [0, 1] as const) {
    let name: AbilityName | null = null;
    let mixed = false;
    const bits: number[] = [];
    for (const s of squads) {
      const a = s.abilities?.[slot];
      if (a === undefined || a === null) continue;
      if (name !== null && name !== a) mixed = true;
      name = a;
      bits.push(flagsOf(pairs, s.id));
    }
    if (name === null) continue;
    if (mixed) {
      out.push({ slot, label: 'Ability', pressed: null, enabled: true });
    } else if (name === 'brace') {
      const braced = bits.every((b) => (b & AbilityBit.Braced) !== 0);
      out.push({ slot, label: 'Brace', pressed: braced, enabled: true });
    } else if (name === 'deploy') {
      const packed = bits.some((b) => (b & AbilityBit.Packed) !== 0);
      out.push({ slot, label: packed ? 'Deploy' : 'Pack', pressed: null, enabled: true });
    } else {
      const loaded = bits.some((b) => (b & AbilityBit.VolleyLoaded) !== 0);
      const ready = bits.some(
        (b) => (b & AbilityBit.VolleyReady) !== 0 && (b & AbilityBit.VolleyLoaded) === 0,
      );
      out.push({
        slot,
        label: loaded ? 'Volley loaded' : 'Volley',
        pressed: loaded,
        enabled: ready,
      });
    }
  }
  return out;
}

/** The bar's buttons; none while a structure is selected (its panel takes the slot). */
export const selectedAbilityButtons = computed<readonly AbilityButton[]>(() =>
  selectedStructure.value ? [] : abilityButtons(selectedSquadInfo.value, squadAbilities.value),
);
