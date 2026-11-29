import {
  canTrain,
  productionActions,
  selectedStructure,
  structureStatus,
  type ProductionOption,
  type StructureInfo,
} from './productionState';

function TrainButton(props: { structure: StructureInfo; option: ProductionOption }) {
  const { structure: s, option: o } = props;
  const live = canTrain(s, o);
  return (
    <button
      type="button"
      class="hf-button hf-train"
      data-testid="train-button"
      disabled={!live}
      aria-label={`Train ${o.name}, ${o.cost} Flux, ${o.cp} Command Points`}
      onClick={() => productionActions.train(s.id, o.unitType)}
    >
      <span class="hf-train-name">{o.name}</span>
      <span class="hf-train-cost hf-num">
        {o.cost} · {o.cp} CP
      </span>
    </button>
  );
}

/**
 * Production panel for the selected structure: its state, one Train button per unit it offers,
 * and Cancel and Rally. It only displays and calls `productionActions`; app/ turns those into
 * intents. Sits in the squad panel's slot (the two are never shown together) and takes taps.
 */
export function ProductionPanel() {
  const s = selectedStructure.value;
  if (!s) return null;
  const status = structureStatus(s);
  return (
    <div class="hf-panel hf-production" data-testid="production-panel">
      <div class="hf-production-head">
        <span class="hf-display hf-production-name" data-testid="structure-name">
          {s.name}
        </span>
        <span class={`hf-status hf-status-${status.tone}`} data-testid="structure-status">
          {status.label}
        </span>
      </div>
      {s.options.length > 0 && (
        <div class="hf-train-grid">
          {s.options.map((o) => (
            <TrainButton key={o.unitType} structure={s} option={o} />
          ))}
        </div>
      )}
      {s.complete && s.options.length > 0 && (
        <div class="hf-production-row">
          <button
            type="button"
            class="hf-button"
            data-testid="cancel-button"
            disabled={s.queued === 0}
            onClick={() => productionActions.cancel(s.id)}
          >
            Cancel
          </button>
          <button
            type="button"
            class="hf-button"
            data-testid="rally-button"
            onClick={() => productionActions.rally(s.id)}
          >
            Rally
          </button>
        </div>
      )}
    </div>
  );
}
