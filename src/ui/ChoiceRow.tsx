/** A labelled radio group of buttons: the setup and settings screens' one input widget. */
export interface Choice {
  readonly id: string;
  readonly label: string;
}

export function ChoiceRow(props: {
  title: string;
  value: string;
  choices: readonly Choice[];
  set: (id: string) => void;
  test: string;
}) {
  return (
    <div class="menu-row">
      <div class="menu-label">{props.title}</div>
      <div class="menu-choices" role="radiogroup" aria-label={props.title}>
        {props.choices.map((c) => (
          <button
            type="button"
            role="radio"
            aria-checked={props.value === c.id}
            class={`hf-button menu-choice${props.value === c.id ? ' menu-choice-on' : ''}`}
            data-testid={`menu-${props.test}-${c.id}`}
            onClick={() => props.set(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}
