import { updateReady } from './state';

/** Offered when a new build has installed in the background; accepting reloads into it. */
export const updateActions: { accept(): void } = { accept: () => undefined };

export function UpdatePrompt() {
  if (!updateReady.value) return null;
  return (
    <div class="update-prompt hf-panel" data-testid="update-prompt" role="status">
      <span>A new version is ready.</span>
      <button
        type="button"
        class="hf-button"
        data-testid="update-accept"
        onClick={() => updateActions.accept()}
      >
        Reload
      </button>
    </div>
  );
}
