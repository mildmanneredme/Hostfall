import { ChoiceRow } from './ChoiceRow';
import { accessibilityActions, accessibilitySettings } from './state';

const PALETTES = [
  { id: 'default', label: 'Standard' },
  { id: 'blue-orange', label: 'Blue and orange' },
  { id: 'teal-vermillion', label: 'Teal and red' },
  { id: 'light-dark', label: 'Light and dark' },
];
const SCALES = [
  { id: '80', label: '80%' },
  { id: '100', label: '100%' },
  { id: '120', label: '120%' },
  { id: '140', label: '140%' },
];
const MOTION = [
  { id: 'auto', label: 'Auto' },
  { id: 'reduced', label: 'Reduced' },
  { id: 'full', label: 'Full' },
];

/**
 * The accessibility choices (docs/05 section 7), shared by the main menu and the in-game settings
 * panel. `prefix` keeps their test ids apart.
 */
export function AccessibilityRows(props: { prefix: string }) {
  const s = accessibilitySettings.value;
  return (
    <>
      <ChoiceRow
        title="Team colours"
        test={`${props.prefix}palette`}
        value={s.palette}
        choices={PALETTES}
        set={(v) => accessibilityActions.setPalette(v)}
      />
      <ChoiceRow
        title="Interface size"
        test={`${props.prefix}scale`}
        value={s.uiScale}
        choices={SCALES}
        set={(v) => accessibilityActions.setUiScale(v)}
      />
      <ChoiceRow
        title="Motion"
        test={`${props.prefix}motion`}
        value={s.motion}
        choices={MOTION}
        set={(v) => accessibilityActions.setMotion(v)}
      />
    </>
  );
}
