import { signal } from '@preact/signals';
import { MAPS } from '../data/maps';
import { AccessibilityRows } from './AccessibilityRows';
import { ChoiceRow as Row } from './ChoiceRow';
import { QUALITY_NAMES } from '../render/quality';
import {
  fullscreenActions,
  fullscreenAvailable,
  graphicsActions,
  graphicsSettings,
  menuOpen,
  savedMatch,
  savedReplays,
} from './state';

/** Army sizes the setup offers: soldiers in total, both sides together. */
const SIZES = [
  { id: 'small', label: 'Small', soldiers: 1_000 },
  { id: 'medium', label: 'Medium', soldiers: 4_000 },
  { id: 'large', label: 'Large', soldiers: 10_000 },
] as const;
const LEVELS = [
  { id: 'easy', label: 'Easy' },
  { id: 'normal', label: 'Normal' },
  { id: 'hard', label: 'Hard' },
] as const;

const GRAPHICS = [
  { id: 'auto', label: 'Auto' },
  ...QUALITY_NAMES.map((n) => ({ id: n, label: n.charAt(0).toUpperCase() + n.slice(1) })),
];
const FRAME_RATES = [
  { id: '30', label: '30 fps' },
  { id: '60', label: '60 fps' },
];

const level = signal<string>('normal');
const size = signal<string>('medium');
const map = signal<string>(MAPS[0]?.id ?? '');

function start(): void {
  const soldiers = SIZES.find((s) => s.id === size.value)?.soldiers ?? 4_000;
  const q = new URLSearchParams({
    scenario: 'sandbox',
    map: map.value,
    n: String(soldiers),
    ai: level.value,
  });
  location.assign(`${location.pathname}?${q.toString()}`);
}

// The menu opens once, with the page: put the keyboard on its main button so Enter starts a match.
let startFocused = false;
const focusStart = (el: HTMLButtonElement | null): void => {
  if (!el || startFocused) return;
  startFocused = true;
  el.focus({ preventScroll: true });
};

/** Main menu and skirmish setup: shown over the empty battlefield when the page opens with no parameters. */
export function MainMenu() {
  if (!menuOpen.value) return null;
  return (
    <div class="menu" data-testid="main-menu">
      <div class="menu-panel hf-panel">
        <h1 class="menu-title">Hostfall</h1>
        <div class="menu-sub">Skirmish against the AI</div>
        <Row
          title="Difficulty"
          test="level"
          value={level.value}
          choices={LEVELS}
          set={(v) => (level.value = v)}
        />
        <Row
          title="Army size"
          test="size"
          value={size.value}
          choices={SIZES}
          set={(v) => (size.value = v)}
        />
        <Row
          title="Map"
          test="map"
          value={map.value}
          choices={MAPS.map((m) => ({ id: m.id, label: m.name }))}
          set={(v) => (map.value = v)}
        />
        <Row
          title="Graphics"
          test="quality"
          value={graphicsSettings.value.quality}
          choices={GRAPHICS}
          set={(v) => graphicsActions.setQuality(v)}
        />
        <Row
          title="Frame rate"
          test="fps"
          value={graphicsSettings.value.fps60 ? '60' : '30'}
          choices={FRAME_RATES}
          set={(v) => graphicsActions.setFps60(v === '60')}
        />
        <AccessibilityRows prefix="" />
        {fullscreenAvailable.value && (
          <button
            type="button"
            class="hf-button menu-choice"
            data-testid="menu-fullscreen"
            onClick={() => fullscreenActions.toggle()}
          >
            Fullscreen
          </button>
        )}
        {savedMatch.value && (
          <a
            class="hf-button menu-start"
            data-testid="menu-resume"
            href={`${location.pathname}?resume=1`}
          >
            Resume match · {savedMatch.value.label}
          </a>
        )}
        <button
          type="button"
          class="hf-button menu-start"
          data-testid="menu-start"
          ref={focusStart}
          onClick={start}
        >
          Start skirmish
        </button>
        {savedReplays.value.length > 0 && (
          <div class="menu-row" data-testid="menu-replays">
            <div class="menu-label">Watch a replay</div>
            <div class="menu-choices">
              {savedReplays.value.map((r) => (
                <a
                  class="hf-button menu-choice"
                  data-testid="menu-replay"
                  href={`${location.pathname}?replay=${r.id}`}
                >
                  {r.label}
                </a>
              ))}
            </div>
          </div>
        )}
        <div class="menu-help">
          You command the west base. Tap or click a squad to select it, then tap or right-click the
          ground to send it there. Select a structure to train squads. A Depot on a Wellspring earns
          Flux. Drag to pan; scroll or pinch to zoom. Destroy the enemy Bastion to win.
        </div>
      </div>
    </div>
  );
}
