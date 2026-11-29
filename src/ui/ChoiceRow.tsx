/** A labelled radio group of buttons: the setup and settings screens' one input widget. */
export interface Choice {
  readonly id: string;
  readonly label: string;
}

/**
 * Keyboard use follows the radio-group pattern: Tab enters the group at the chosen button (one tab
 * stop per group), the arrow keys move the choice and the focus together, Home and End jump to the
 * ends.
 */
export function ChoiceRow(props: {
  title: string;
  value: string;
  choices: readonly Choice[];
  set: (id: string) => void;
  test: string;
}) {
  const { choices } = props;
  const chosen = choices.findIndex((c) => c.id === props.value);
  const onKeyDown = (e: KeyboardEvent): void => {
    const group = e.currentTarget as HTMLElement;
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
    const at = buttons.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    let next = at;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (at + 1) % buttons.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (at - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else return;
    e.preventDefault();
    // The game's window-level keyboard handler pans the camera on arrows: keep them here.
    e.stopPropagation();
    const target = choices[next];
    if (target) props.set(target.id);
    buttons[next]?.focus();
  };
  return (
    <div class="menu-row">
      <div class="menu-label">{props.title}</div>
      <div class="menu-choices" role="radiogroup" aria-label={props.title} onKeyDown={onKeyDown}>
        {choices.map((c, i) => (
          <button
            type="button"
            role="radio"
            aria-checked={props.value === c.id}
            tabIndex={i === (chosen < 0 ? 0 : chosen) ? 0 : -1}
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
