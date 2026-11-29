import { menuOpen, simStats } from './state';

/** Shown between choosing Start and the first snapshot from the sim worker. */
export function LoadingScreen() {
  if (menuOpen.value || simStats.value.tick > 0 || simStats.value.winner >= 0) return null;
  return (
    <div class="menu" data-testid="loading" role="status">
      <div class="menu-panel hf-panel">
        <h1 class="menu-title">Hostfall</h1>
        <div class="menu-sub">Loading the battlefield…</div>
      </div>
    </div>
  );
}
