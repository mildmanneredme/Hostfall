import { updateReady } from '../ui/state';

/**
 * Installable, offline-capable game (M9-T3). The service worker is written by the build (see
 * `offlineWorker` in vite.config.ts). A new version installs in the background and waits; the
 * player gets an "update ready" prompt and the swap happens only when they accept, never in the
 * middle of a match.
 */
export function registerOfflineWorker(): void {
  if (!import.meta.env.PROD) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  // Automation and `?nosw` run without it, so tests never see a stale cached build.
  if (navigator.webdriver || new URLSearchParams(location.search).has('nosw')) return;

  // Reload only for an update the player accepted. The first install also fires
  // `controllerchange` (the worker claims the page), and that must never reset a running match.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateAccepted || reloading) return;
    reloading = true;
    location.reload();
  });

  void navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((registration) => {
      const offer = (worker: ServiceWorker): void => {
        // Only a replacement counts: the very first install has nothing to update.
        if (!navigator.serviceWorker.controller) return;
        updateReady.value = true;
        applyUpdate = () => worker.postMessage({ type: 'SKIP_WAITING' });
      };
      if (registration.waiting) offer(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed') offer(worker);
        });
      });
      // Long sessions (installed apps stay open for days) check for a new build now and then.
      setInterval(() => void registration.update().catch(() => undefined), 60 * 60 * 1000);
    })
    .catch(() => undefined);
}

let applyUpdate: () => void = () => undefined;
let updateAccepted = false;
let reloading = false;

/** Activates the waiting worker; the page reloads itself when it takes over. */
export function acceptUpdate(): void {
  updateAccepted = true;
  applyUpdate();
}

/** Where the Fullscreen API exists (not iPhone Safari), and landscape where it can be locked. */
export function fullscreenSupported(): boolean {
  return typeof document !== 'undefined' && document.fullscreenEnabled === true;
}

export async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (o: string) => Promise<void>;
    };
    await orientation.lock?.('landscape').catch(() => undefined);
  } catch {
    // refused (no user gesture, or the browser forbids it): the game plays as it was
  }
}
