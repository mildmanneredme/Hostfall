import type { CameraControl } from './cameraControl';

/**
 * Keyboard camera keys. These are the defaults until the bindings file lands (M4-T5), which owns
 * remapping; only the codes live here, so T5 can replace the table without touching the logic.
 */
export const CAMERA_KEYS = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  zoomIn: ['Equal', 'NumpadAdd', 'PageUp'],
  zoomOut: ['Minus', 'NumpadSubtract', 'PageDown'],
} as const;

const ALL_CODES: ReadonlySet<string> = new Set([
  ...CAMERA_KEYS.left,
  ...CAMERA_KEYS.right,
  ...CAMERA_KEYS.up,
  ...CAMERA_KEYS.down,
  ...CAMERA_KEYS.zoomIn,
  ...CAMERA_KEYS.zoomOut,
]);

/** Wires held-key pan and zoom-stop keys to a camera control. Returns a disposer. */
export function attachCameraKeys(control: CameraControl, target: Window = window): () => void {
  // Only the mapped camera keys are tracked, per attachment.
  const held = new Set<string>();
  const axis = (neg: readonly string[], pos: readonly string[]): number =>
    (pos.some((c) => held.has(c)) ? 1 : 0) - (neg.some((c) => held.has(c)) ? 1 : 0);
  const sync = (): void => {
    control.setKeyPan(
      axis(CAMERA_KEYS.left, CAMERA_KEYS.right),
      axis(CAMERA_KEYS.up, CAMERA_KEYS.down),
    );
  };
  const typing = (e: KeyboardEvent): boolean => {
    const el = e.target as HTMLElement | null;
    return (
      el !== null && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
    );
  };
  const onDown = (e: KeyboardEvent): void => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((CAMERA_KEYS.zoomIn as readonly string[]).includes(e.code)) {
      if (!e.repeat) control.stepZoom(-1);
      e.preventDefault();
      return;
    }
    if ((CAMERA_KEYS.zoomOut as readonly string[]).includes(e.code)) {
      if (!e.repeat) control.stepZoom(1);
      e.preventDefault();
      return;
    }
    if (!ALL_CODES.has(e.code)) return;
    held.add(e.code);
    sync();
    // Arrow and page keys must not also scroll the page.
    e.preventDefault();
  };
  const onUp = (e: KeyboardEvent): void => {
    held.delete(e.code);
    sync();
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
    control.setKeyPan(0, 0);
  };
}
