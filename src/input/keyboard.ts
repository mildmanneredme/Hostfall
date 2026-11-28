import type { ActionId, Bindings } from './bindings';
import type { CameraControl } from './cameraControl';

/**
 * Keyboard input (docs/05 section 2). Which key does what is the bindings table's business
 * (bindings.ts); this wires key events to it. Camera keys are handled here (held-key pan and the
 * zoom-stop keys); every other action is passed to `onAction`.
 */

export interface KeyboardOptions {
  readonly bindings: Bindings;
  readonly camera: CameraControl;
  hasSelection(): boolean;
  /** A resolved action other than pan and zoom. */
  onAction(action: ActionId): void;
}

function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return (
    el !== null && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
  );
}

/** Wires the keyboard to the bindings table. Returns a disposer. */
export function attachKeyboard(options: KeyboardOptions, target: Window = window): () => void {
  const { bindings, camera } = options;
  // Held pan keys by physical code, each with the pan actions its chord resolved to when it went
  // down, so two actions sharing a code under different modifiers stay apart.
  const held = new Map<string, ActionId[]>();
  const axis = (neg: ActionId, pos: ActionId): number => {
    let n = 0;
    for (const actions of held.values()) {
      if (actions.includes(pos)) n++;
      if (actions.includes(neg)) n--;
    }
    return Math.max(-1, Math.min(1, n));
  };
  const sync = (): void => {
    camera.setKeyPan(axis('panLeft', 'panRight'), axis('panUp', 'panDown'));
  };

  const onDown = (e: KeyboardEvent): void => {
    if (typing(e)) return;
    const actions = bindings.resolve(e, options.hasSelection());
    if (actions.length === 0) return;
    let handled = false;
    for (const action of actions) {
      switch (action) {
        case 'panLeft':
        case 'panRight':
        case 'panUp':
        case 'panDown':
          held.set(e.code, [...(held.get(e.code) ?? []).filter((a) => a !== action), action]);
          sync();
          handled = true;
          break;
        case 'zoomIn':
          if (!e.repeat) camera.stepZoom(-1);
          handled = true;
          break;
        case 'zoomOut':
          if (!e.repeat) camera.stepZoom(1);
          handled = true;
          break;
        default:
          if (!e.repeat) options.onAction(action);
          handled = true;
      }
    }
    // Arrow, page and space keys must not also scroll the page.
    if (handled) e.preventDefault();
  };
  const onUp = (e: KeyboardEvent): void => {
    if (held.delete(e.code)) sync();
  };
  const onBlur = (): void => {
    held.clear();
    sync();
  };
  target.addEventListener('keydown', onDown);
  target.addEventListener('keyup', onUp);
  target.addEventListener('blur', onBlur);
  return () => {
    target.removeEventListener('keydown', onDown);
    target.removeEventListener('keyup', onUp);
    target.removeEventListener('blur', onBlur);
    held.clear();
    camera.setKeyPan(0, 0);
  };
}
