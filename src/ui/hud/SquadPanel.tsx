import { selectedSquadInfo, type SquadInfo } from './hudState';
import { selectedStructure } from './productionState';

/** Health bar colour band: danger below 0.35, warning below 0.65, else ok. */
export function healthBand(health: number): 'ok' | 'warn' | 'danger' {
  return health < 0.35 ? 'danger' : health < 0.65 ? 'warn' : 'ok';
}

function pct(v: number): number {
  return Math.round(Math.min(1, Math.max(0, v)) * 100);
}

function Meter(props: { label: string; value: number; band: string; testid: string }) {
  const p = pct(props.value);
  return (
    <div class="hf-meter-row">
      <span class="hf-label">{props.label}</span>
      <div
        class="hf-meter"
        role="meter"
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={p}
        data-testid={props.testid}
      >
        <div class={`hf-meter-fill hf-meter-${props.band}`} style={{ width: `${p}%` }} />
      </div>
      <span class="hf-num hf-meter-num">{p}%</span>
    </div>
  );
}

/**
 * Squad info panel: name, strength and health of the selected squad (art doc 1.9 tokens).
 * Read-only, so it has no controls and nothing hover-only. With several squads selected it
 * shows the first and a count of the rest.
 */
export function SquadPanel() {
  const list = selectedSquadInfo.value;
  // The production panel takes this slot while a structure is selected.
  if (list.length === 0 || selectedStructure.value) return null;
  const s: SquadInfo = list[0]!;
  return (
    <section class="hf-panel hf-squad-panel" data-testid="squad-panel" aria-label="Selected squad">
      <h2 class="hf-heading hf-squad-name">{s.name}</h2>
      {list.length > 1 && (
        <span class="hf-label" data-testid="squad-more">
          +{list.length - 1} more selected
        </span>
      )}
      <div class="hf-squad-strength">
        <span class="hf-label">Strength</span>
        <span class="hf-num" data-testid="squad-strength">
          {s.count} / {s.maxCount}
        </span>
      </div>
      <Meter label="Health" value={s.health} band={healthBand(s.health)} testid="squad-health" />
      {s.morale !== null && (
        <Meter label="Morale" value={s.morale} band={healthBand(s.morale)} testid="squad-morale" />
      )}
    </section>
  );
}
