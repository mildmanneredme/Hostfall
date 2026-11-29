import { AccessibilityRows } from './AccessibilityRows';
import { ChoiceRow } from './ChoiceRow';
import {
  graphicsActions,
  graphicsSettings,
  hudActions,
  hudModes,
  hudSelection,
  hudSettings,
  type HudModes,
} from './state';

/**
 * Minimal temporary touch HUD (M4-T5, docs/05 section 3): the sticky mode buttons, attack-move,
 * hold, deselect and the zoom rocker, plus the two input settings. Every button is at least the
 * theme's touch size (44 px). The real command panel and army bar replace this in the HUD milestone.
 */

const MODES: readonly { name: keyof HudModes; label: string; hint: string }[] = [
  { name: 'select', label: 'Select', hint: 'Then drag a lasso around squads' },
  { name: 'multi', label: 'Multi', hint: 'Taps add to the selection' },
  { name: 'paint', label: 'Paint', hint: 'Then drag a path' },
  { name: 'queue', label: 'Queue', hint: 'Orders are added to the queue' },
];

const GRAPHICS = [
  { id: 'auto', label: 'Auto' },
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];
const FRAME_RATES = [
  { id: '30', label: '30 fps' },
  { id: '60', label: '60 fps' },
];

export function TouchControls() {
  const modes = hudModes.value;
  const selected = hudSelection.value;
  const settings = hudSettings.value;
  return (
    <>
      <div class="hud-cluster hud-left" data-testid="hud-modes">
        {MODES.map((m) => (
          <button
            key={m.name}
            type="button"
            class="hf-button hud-button"
            aria-pressed={modes[m.name]}
            title={m.hint}
            data-testid={`hud-${m.name}`}
            onClick={() => hudActions.toggleMode(m.name)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div class="hud-cluster hud-right" data-testid="hud-orders">
        <button
          type="button"
          class="hf-button hud-button"
          aria-pressed={modes.attackMove}
          disabled={selected === 0}
          data-testid="hud-attackMove"
          onClick={() => hudActions.toggleMode('attackMove')}
        >
          Attack
        </button>
        <button
          type="button"
          class="hf-button hud-button"
          disabled={selected === 0}
          data-testid="hud-hold"
          onClick={() => hudActions.hold()}
        >
          Hold
        </button>
        <button
          type="button"
          class="hf-button hud-button"
          disabled={selected === 0}
          data-testid="hud-deselect"
          onClick={() => hudActions.deselect()}
        >
          Deselect
        </button>
        <div class="hud-rocker" role="group" aria-label="Zoom">
          <button
            type="button"
            class="hf-button hud-button"
            aria-label="Zoom in"
            data-testid="hud-zoom-in"
            onClick={() => hudActions.zoom(-1)}
          >
            +
          </button>
          <button
            type="button"
            class="hf-button hud-button"
            aria-label="Zoom out"
            data-testid="hud-zoom-out"
            onClick={() => hudActions.zoom(1)}
          >
            −
          </button>
        </div>
      </div>
      <details class="hud-settings" data-testid="hud-settings">
        <summary class="hf-button hud-button" aria-label="Input settings">
          ⚙
        </summary>
        <div class="hud-settings-body">
          <label class="hud-check">
            <input
              type="checkbox"
              checked={settings.edgeScroll}
              data-testid="setting-edgeScroll"
              onChange={(e) =>
                hudActions.setSetting('edgeScroll', (e.currentTarget as HTMLInputElement).checked)
              }
            />
            Edge scroll
          </label>
          <label class="hud-check">
            <input
              type="checkbox"
              checked={settings.haptics}
              data-testid="setting-haptics"
              onChange={(e) =>
                hudActions.setSetting('haptics', (e.currentTarget as HTMLInputElement).checked)
              }
            />
            Haptics
          </label>
          <ChoiceRow
            title="Graphics"
            test="hud-quality"
            value={graphicsSettings.value.quality}
            choices={GRAPHICS}
            set={(v) => graphicsActions.setQuality(v)}
          />
          <ChoiceRow
            title="Frame rate"
            test="hud-fps"
            value={graphicsSettings.value.fps60 ? '60' : '30'}
            choices={FRAME_RATES}
            set={(v) => graphicsActions.setFps60(v === '60')}
          />
          <AccessibilityRows prefix="hud-" />
        </div>
      </details>
    </>
  );
}
