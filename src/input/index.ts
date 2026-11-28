import { createIntentBus, type IntentBus } from './bus';
import { attachPointerInput, type DomAdapter } from './domAdapter';
import { createMapper, type Mapper, type MapperContext, type Modes } from './mapper';
import type { PointerKind } from './types';

export * from './types';
export * from './thresholds';
export { createIntentBus, type IntentBus } from './bus';
export { createRecogniser, type Recogniser } from './gestures';
export {
  createMapper,
  type Mapper,
  type MapperContext,
  type Modes,
  type ModeName,
  type DragPreview,
} from './mapper';
export { createCameraControl, type CameraControl, type CameraLike } from './cameraControl';
export { attachKeyboard, type KeyboardOptions } from './keyboard';
export {
  createBindings,
  chordOf,
  normaliseChord,
  DEFAULT_BINDINGS,
  GROUP_NUMBERS,
  NEEDS_SELECTION,
  type ActionId,
  type Bindings,
  type BindingTable,
  type BindingOverrides,
} from './bindings';
export {
  createControlGroups,
  GROUP_COUNT,
  GROUP_DOUBLE_TAP_MS,
  type ControlGroups,
} from './controlGroups';
export {
  BINDINGS_KEY,
  browserStorage,
  SETTINGS_KEY,
  DEFAULT_SETTINGS,
  loadBindings,
  loadSettings,
  saveBindings,
  saveSettings,
  type InputSettings,
  type KeyValueStorage,
} from './settings';
export { SquadTable, MAX_SQUADS } from './squadTable';
export { Selection } from './selection';
export {
  createPicker,
  insidePolygon,
  CHOOSER_PX,
  MIN_HIT_HALF_PX,
  type GroundView,
  type Picker,
} from './picking';
export {
  createSelectionControl,
  type ChooserEntry,
  type SelectionControl,
} from './selectionControl';
export {
  createOrderControl,
  holdSelected,
  bradsOf,
  MAX_PATH_WAYPOINTS,
  type OrderCommand,
  type OrderContext,
  type OrderControl,
} from './orderControl';
export { createOrderTracker, OrderKind, type OrderKindId, type OrderTracker } from './orderTracker';
export { attachPointerInput, type DomAdapter } from './domAdapter';

export interface InputSystem {
  readonly bus: IntentBus;
  readonly mapper: Mapper;
  readonly adapter: DomAdapter;
  dispose(): void;
}

/** Wires the DOM adapter, gesture recogniser, intent mapper and bus for one element. */
export function createInput(
  el: HTMLElement,
  ctx: MapperContext,
  hooks: { onKind?: (kind: PointerKind) => void; onModes?: (modes: Readonly<Modes>) => void } = {},
): InputSystem {
  const bus = createIntentBus();
  const mapper = createMapper(ctx, (i) => bus.emit(i), hooks.onModes);
  const adapter = attachPointerInput(el, (g) => mapper.gesture(g), hooks.onKind);
  return { bus, mapper, adapter, dispose: () => adapter.dispose() };
}
