import type { Intent } from './types';

/** Fan-out for intents. The app subscribes once; devices, hotkeys and HUD buttons emit. */
export interface IntentBus {
  emit(intent: Intent): void;
  subscribe(listener: (intent: Intent) => void): () => void;
}

export function createIntentBus(): IntentBus {
  const listeners = new Set<(intent: Intent) => void>();
  return {
    emit(intent) {
      for (const l of listeners) l(intent);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
