import { MAPS } from '../data/maps';
import {
  Selection,
  SquadTable,
  attachKeyboard,
  browserStorage,
  createBindings,
  createControlGroups,
  loadBindings,
  loadSettings,
  saveSettings,
  type ActionId,
  createCameraControl,
  createInput,
  createOrderControl,
  createOrderTracker,
  holdSelected,
  createPicker,
  createSelectionControl,
  type GroundView,
  type Intent,
} from '../input';
import { MAX_SOLDIERS } from '../sim/snapshot';
import { QUALITY_PRESETS, isQualityName, type QualityName } from '../render/quality';
import { createFxFeed } from '../render/fx';
import { createStage } from '../render/stage';
import {
  chooserActions,
  debugStats,
  fps,
  frameMs,
  fullscreenActions,
  fullscreenAvailable,
  accessibilityActions,
  accessibilitySettings,
  graphicsActions,
  graphicsSettings,
  hudActions,
  updateActions,
  hudModes,
  hudSelection,
  hudSettings,
  menuOpen,
  mountOverlay,
  overlapChooser,
  economyState,
  matchFinal,
  replayState,
  resumeActions,
  resumeState,
  savedMatch,
  savedReplays,
  squadAbilities,
  simStats,
  localSeat as localSeatSignal,
  abilityActions,
  productionActions,
  twoSeats,
  type AbilityName,
} from '../ui';
import type { ProductionCatalog } from '../sim/protocol';
import { latchSummary } from '../ui/matchStats';
import { createHudFeed } from './hudFeed';
import { createProductionFeed } from './production';
import { createSimBridge } from './simBridge';
import { findReplay, loadReplays, saveReplay } from './replayStore';
import { clearAutosave, loadAutosave, mergeAutosave, saveAutosave } from './autosaveStore';
import type { Replay } from '../sim/core/replay';
import { formatDuration, resultTitle } from '../ui/matchStats';
import '../ui/theme.css';
import './style.css';
import { createFpsMeter } from './fps';
import { watchFold } from './foldable';
import {
  isMotionChoice,
  isUiScale,
  loadAccessibility,
  motionReduced,
  saveAccessibility,
  type AccessibilityChoice,
} from './accessibilityStore';
import { CALM_UNIFORM, setCalmMotion } from '../render/motion';
import { TEAM_COLOURS } from '../render/materials/unitMaterial';
import { activeTeamPalette, applyTeamPalette, isTeamPaletteName } from '../render/teamPalette';
import { acceptUpdate, fullscreenSupported, registerOfflineWorker, toggleFullscreen } from './pwa';
import { loadGraphics, saveGraphics, type GraphicsChoice } from './graphicsStore';
import { createGovernor, rungIndexFor, startRung, type GovernorChange } from './governor';

const params = new URLSearchParams(location.search);

const stageRoot = document.getElementById('stage');
const overlayRoot = document.getElementById('overlay');
if (!stageRoot || !overlayRoot) throw new Error('Missing #stage or #overlay in index.html');

// The game runs on a real map: `?map=<id>` picks one, the first is the default.
// A replay (`?replay=<id>`) brings its own map, so the stage and the worker use the same one.
const saved = params.has('replay') ? findReplay(params.get('replay') ?? '') : null;
// `?resume=1` continues the autosaved match: it brings its own settings and its log so far.
const resuming = !saved && params.get('resume') === '1' ? loadAutosave() : null;
const mapDef =
  MAPS.find((m) => m.id === (saved?.setup.mapId ?? resuming?.setup.mapId ?? params.get('map'))) ??
  MAPS[0];
const stage = createStage(stageRoot, mapDef);
// Sim combat events (shots, hits, deaths, shells) launch the particle effects.
const fxFeed = createFxFeed(stage.fx, stage.units.squads);
mountOverlay(overlayRoot);

// `?quality=low|medium|high` picks a preset (a test hook: software-GL runners draw Medium slowly).
const qualityParam = params.get('quality');
if (isQualityName(qualityParam)) stage.setQuality(qualityParam);

// Quality governor (performance doc section 4): starts from the remembered preset or a guess from
// the hardware, then steps down when frames run long and back up when there is headroom. An
// explicit `?quality=` pins the preset and turns it off, as does an automated browser (tests want fixed output).
const QUALITY_KEY = 'hostfall.quality';
function storedQuality(): QualityName | null {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    return isQualityName(v) ? v : null;
  } catch {
    return null;
  }
}
function rememberQuality(name: QualityName): void {
  try {
    localStorage.setItem(QUALITY_KEY, name);
  } catch {
    // storage unavailable: the governor still works, it just forgets next session
  }
}
let graphics: GraphicsChoice = loadGraphics(browserStorage());
const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
const governor =
  isQualityName(qualityParam) || navigator.webdriver
    ? null
    : createGovernor({
        start: startRung({
          stored: storedQuality(),
          coarsePointer,
          cores: navigator.hardwareConcurrency || 4,
          memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4,
        }),
        cap30: coarsePointer,
      });
let frameCap30 = governor?.current().capped30 ?? false;
graphicsSettings.value = {
  quality: isQualityName(qualityParam) ? qualityParam : (graphics.quality ?? 'auto'),
  fps60: !frameCap30,
};
function applyGovernor(change: GovernorChange): void {
  frameCap30 = change.capped30;
  govFrames = 0; // a setQuality hitch is not evidence
  govTime = 0;
  const preset = QUALITY_PRESETS[change.rung.quality];
  stage.setQuality(change.rung.quality, preset.pixelRatioCap * change.rung.scale);
  if (!graphics.quality) rememberQuality(change.rung.quality);
  if (graphics.fps60 === null)
    graphicsSettings.value = { ...graphicsSettings.value, fps60: !change.capped30 };
}
const GOVERNOR_WARMUP_MS = 4_000;
const GOVERNOR_WINDOW_MS = 500;
/** A window slower than this is a hidden tab or a stall, not load: it is not evidence. */
const GOVERNOR_STALL_MS = 200;
let govFrames = 0;
let govTime = 0;
let lastRenderAt = 0;
// Settings choices: a fixed preset pins the ladder, a frame-rate choice locks the cap. Without a
// governor (`?quality=`, automation) a fixed preset is applied straight to the stage.
function applyGraphics(startup = false): void {
  if (governor) {
    if (graphics.quality) governor.pin(rungIndexFor(graphics.quality));
    else governor.unpin();
    if (graphics.fps60 !== null) governor.setCap30(!graphics.fps60);
    applyGovernor(governor.current());
  } else {
    // At start-up an explicit `?quality=` wins over the saved choice.
    if (graphics.quality && !(startup && isQualityName(qualityParam)))
      stage.setQuality(graphics.quality);
    if (graphics.fps60 !== null) frameCap30 = !graphics.fps60;
  }
  graphicsSettings.value = {
    quality: startup && isQualityName(qualityParam) ? qualityParam : (graphics.quality ?? 'auto'),
    fps60: governor ? !governor.current().capped30 : !frameCap30,
  };
}
function chooseGraphics(patch: Partial<GraphicsChoice>): void {
  graphics = { ...graphics, ...patch };
  saveGraphics(graphics, browserStorage());
  applyGraphics();
}
graphicsActions.setQuality = (v) => chooseGraphics({ quality: isQualityName(v) ? v : null });
graphicsActions.setFps60 = (on) => chooseGraphics({ fps60: on });
if (governor && graphics.quality === null && graphics.fps60 === null) {
  applyGovernor(governor.current());
} else {
  applyGraphics(true);
}

// Accessibility (M9-T6): team palette, HUD size (CSS zoom on the overlay) and reduced motion, which
// follows the operating system until the player chooses. Applied before the first frame.
let access: AccessibilityChoice = loadAccessibility(browserStorage());
const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
function applyAccessibility(): void {
  applyTeamPalette(access.palette);
  setCalmMotion(motionReduced(access.motion, motionQuery?.matches ?? false));
  overlayRoot?.style.setProperty('--hf-ui-scale', String(access.uiScale));
  accessibilitySettings.value = {
    palette: access.palette,
    uiScale: String(Math.round(access.uiScale * 100)),
    motion: access.motion,
  };
}
function chooseAccessibility(patch: Partial<AccessibilityChoice>): void {
  access = { ...access, ...patch };
  saveAccessibility(access, browserStorage());
  applyAccessibility();
  hudFeed.redrawMinimap();
}
accessibilityActions.setPalette = (id) => {
  if (isTeamPaletteName(id)) chooseAccessibility({ palette: id });
};
accessibilityActions.setUiScale = (id) => {
  const v = Number(id) / 100;
  if (isUiScale(v)) chooseAccessibility({ uiScale: v });
};
accessibilityActions.setMotion = (id) => {
  if (isMotionChoice(id)) chooseAccessibility({ motion: id });
};
motionQuery?.addEventListener?.('change', () => applyAccessibility());
applyAccessibility();

// Imported unit models (A-T11): the manifest lists the unit types that replace their procedural
// recipe; a missing manifest or a failed model leaves the recipe in place. `?models=sample`
// loads the sample manifest, `?models=off` skips loading.
const modelsParam = params.get('models');
if (modelsParam !== 'off') {
  const manifest =
    modelsParam === 'sample'
      ? './assets/units/sample-manifest.json'
      : './assets/units/manifest.json';
  void stage
    .loadModels(manifest)
    .then((report) => {
      for (const f of report.failed) console.warn(`Unit model ${f.name} not loaded: ${f.error}`);
    })
    .catch((error: unknown) => console.warn('Unit models not loaded:', error));
}

// The sim runs in a worker (M2-T4): `?n=` sets the soldier count, `?slowSim=<ms>` makes every
// tick busy-wait that long (a test hook showing the main thread stays responsive).
// With no parameters at all the page opens the main menu over an empty battlefield (`?menu=off`
// keeps the demo march for tests and the bench).
const menuMode = location.search === '';
menuOpen.value = menuMode;
const requested = menuMode ? 0 : Number(params.get('n') ?? 10_000);
const soldierTarget = Math.min(
  MAX_SOLDIERS,
  Math.max(0, Number.isFinite(requested) ? requested : 0),
);
const slowSim = Number(params.get('slowSim') ?? 0);
const scenarioParam = params.get('scenario');
const aiParam = params.get('ai');
const aiSeatParam = scenarioParam === 'sandbox' && aiParam !== null ? 1 : -1;
// A replay plays with its own settings and recorded orders, and takes no input.
const matchSetup = saved?.setup ??
  resuming?.setup ?? {
    seed: 1,
    soldiers: soldierTarget,
    mapId: mapDef?.id ?? '',
    difficulty: aiParam === 'easy' || aiParam === 'hard' ? aiParam : 'normal',
    aiSeat: aiSeatParam,
  };
const bridge = createSimBridge({
  seed: matchSetup.seed,
  scenario:
    saved || resuming
      ? 'sandbox'
      : scenarioParam === 'battle' || scenarioParam === 'swarm' || scenarioParam === 'sandbox'
        ? scenarioParam
        : 'march',
  soldiers: matchSetup.soldiers,
  difficulty: matchSetup.difficulty,
  // In the sandbox, `?ai=` (any level) puts the AI in seat 1; without it both seats are yours.
  ...(matchSetup.aiSeat >= 0 ? { aiSeat: matchSetup.aiSeat } : {}),
  mapId: matchSetup.mapId,
  ...(saved
    ? { playback: { commands: saved.replay.commands, checkpoints: saved.replay.checkpoints } }
    : {}),
  ...(resuming
    ? {
        resume: {
          commands: resuming.replay.commands,
          checkpoints: resuming.replay.checkpoints,
          ticks: resuming.replay.ticks,
        },
      }
    : {}),
  slowMs: Number.isFinite(slowSim) ? Math.max(0, slowSim) : 0,
});
// The replay controls change at once, not when the first snapshot arrives.
if (saved) replayState.value = 'playing';
// A finished skirmish is kept so the menu can play it back.
bridge.onReplay((replay, winner) => {
  clearAutosave(); // the match is over: nothing left to resume
  saveReplay({
    id: Date.now().toString(36),
    savedAt: Date.now(),
    winner,
    seat: localSeat,
    setup: matchSetup,
    replay,
  });
});
// Autosave (M9-T5): the worker streams the growing command log; the whole log is kept so a closed
// or crashed tab can resume. A replay in playback has no recorder, so it never saves.
let autosaveLog: Replay | null = null;
let matchOver = false;
bridge.onAutosave((m) => {
  autosaveLog = mergeAutosave(autosaveLog, m);
  if (matchOver || autosaveLog.ticks < 1) return;
  saveAutosave({ savedAt: Date.now(), seat: localSeat, setup: matchSetup, replay: autosaveLog });
});
bridge.onResume((status) => {
  resumeState.value = status;
});
resumeActions.discard = () => {
  clearAutosave();
  location.assign(location.pathname);
};
if (resuming) resumeState.value = { fraction: 0, failed: false };
const autosavedNow = loadAutosave();
savedMatch.value = autosavedNow
  ? {
      label: `${formatDuration(autosavedNow.replay.ticks)} · ${autosavedNow.setup.difficulty}`,
    }
  : null;
// The menu lists the saved matches, newest first.
savedReplays.value = loadReplays().map((r) => ({
  id: r.id,
  label: `${resultTitle(r.winner, r.seat)} · ${formatDuration(r.replay.ticks)} · ${r.setup.difficulty}`,
}));

let tickMs = 100; // snapshot interval; shrinks at x2 and x4 so interpolation spans one tick
let lastSnapshotAt = 0;

// Debug hooks for tests: hold the feed (snapshots are dropped, the sim keeps running) and
// let exactly one snapshot through.
let feedHeld = false;
let stepWaiter: (() => void) | null = null;

/** "move 0.08 · script 0.01": per-system moving averages, skipping the ones near zero. */
function systemLine(ms: readonly number[]): string {
  const names = bridge.systemNames();
  let out = '';
  for (let i = 0; i < ms.length; i++) {
    const v = ms[i] as number;
    if (v < 0.005) continue;
    out += `${out ? ' · ' : ''}${names[i] ?? i} ${v.toFixed(2)}`;
  }
  return out;
}

bridge.onSnapshot((reader, ui) => {
  if (resumeState.value && !resumeState.value.failed) resumeState.value = null;
  if (ui.winner >= 0) matchOver = true;
  simStats.value = {
    tick: ui.tick,
    tickMsMean: ui.tickMsMean,
    tickMsMax: ui.tickMsMax,
    writeMs: ui.writeMs,
    paused: ui.paused,
    speed: ui.speed,
    systems: systemLine(ui.systemMs),
    winner: ui.winner,
  };
  if (saved) replayState.value = ui.replayDrifted ? 'drifted' : 'playing';
  economyState.value = { flux: ui.flux, cpUsed: ui.cpUsed, cpCap: ui.cpCap };
  // The sim keeps running after a winner is set: take the statistics once, at that moment.
  matchFinal.value = latchSummary(
    matchFinal.value,
    ui.winner,
    ui.tick,
    { flux: ui.flux, cpUsed: ui.cpUsed },
    localSeat,
  );
  squadAbilities.value = ui.squadAbility;
  tickMs = 100 / ui.speed;
  if (feedHeld && !stepWaiter) return;
  const now = performance.now();
  stage.units.applySnapshot(reader, now / 1000);
  stage.structures.apply(reader);
  fxFeed.apply(reader, now / 1000);
  squadTable.update(reader);
  // The snapshot carries render slots that units share; selection needs the true unit kind.
  for (let i = 0; i + 1 < ui.squadKinds.length; i += 2) {
    const id = ui.squadKinds[i]!;
    if (squadTable.has(id)) squadTable.unitType[id] = ui.squadKinds[i + 1]!;
  }
  selectionControl.onSnapshot();
  production.onSnapshot(reader, ui);
  orderTracker.onSnapshot(squadTable, ui.tick);
  groups.onSnapshot();
  hudFeed.onSnapshot();
  syncRings();
  syncOrderLines();
  lastSnapshotAt = now;
  if (stepWaiter) {
    const done = stepWaiter;
    stepWaiter = null;
    done();
  }
});

let lastWrites = 0;
let lastReport = 0;
const meter = createFpsMeter((value, ms) => {
  fps.value = value;
  frameMs.value = ms;
  const now = performance.now();
  const { calls, triangles } = stage.stats();
  const writes = stage.units.stats.snapshotWrites;
  const rate = lastReport > 0 ? ((writes - lastWrites) * 1000) / (now - lastReport) : 0;
  lastWrites = writes;
  lastReport = now;
  debugStats.value = {
    soldiers: stage.units.stats.soldiers,
    snapshotWrites: writes,
    writesPerSecond: rate,
    drawCalls: calls,
    triangles,
    drawn: stage.units.stats.drawn,
    lod: stage.units.stats.lod,
  };
  // Read by the e2e render-budget check; cheap and only twice a second.
  stageRoot.dataset['drawCalls'] = String(calls);
  stageRoot.dataset['triangles'] = String(triangles);
});

// Input (M4-T1): pointer events become intents on a bus. Picking (T3) and the camera and
// command handlers (T2, T4) subscribe to it; until then the intents are only logged for `?debug`.
const inputTarget = stageRoot.querySelector<HTMLElement>('canvas#game') ?? stageRoot;
const cameraControl = createCameraControl(stage.camera);
// The sandbox tells us its structure kinds and where each seat starts; open on the local seat's base.
let seatStarts: readonly { readonly x: number; readonly z: number }[] = [];
const jumpToSeat = (): void => {
  const at = seatStarts[localSeat];
  if (at) cameraControl.handle({ type: 'cameraJump', point: { x: at.x, y: at.z } });
};
let unitCatalog: ProductionCatalog | undefined;
const ABILITY_NAMES: readonly (AbilityName | null)[] = [null, 'brace', 'volley', 'deploy'];
void bridge.ready.then((info) => {
  unitCatalog = info.production;
  if (info.structures) stage.structures.setKinds(info.structures);
  production.setCatalog(
    info.production,
    info.structures?.map((s) => s.radius),
  );
  // The sandbox lets one device command both seats, unless the AI plays one of them.
  twoSeats.value = info.production !== undefined && matchSetup.aiSeat < 0;
  if (info.seatStarts) {
    seatStarts = info.seatStarts;
    jumpToSeat();
  }
});

// Picking and selection (M4-T3): the squad table is rebuilt from every snapshot, picking reads it
// through the camera's ground mapping (no raycasts), and the selection model drives the rings.
/** The seat this device plays; the sandbox lets two players share a device (the `seat` intent). */
let localSeat = 0;
const LOCAL_PLAYER = (): number => localSeat;
/** The structure selection and the production panel's feed (sandbox only; empty elsewhere). */
const production = createProductionFeed({ localPlayer: LOCAL_PLAYER });
/** Set by the panel's Rally button: the next tap on the ground sets that structure's rally point. */
let rallyFor = -1;
const squadTable = new SquadTable();
const selection = new Selection();
const groundView: GroundView = {
  get pixelsPerMetreX() {
    return inputTarget.clientWidth / stage.camera.width;
  },
  get pixelsPerMetreZ() {
    return inputTarget.clientHeight / stage.camera.groundDepth;
  },
  toWorld(px, py, out) {
    const ndcX = (2 * px) / Math.max(1, inputTarget.clientWidth) - 1;
    const ndcY = 1 - (2 * py) / Math.max(1, inputTarget.clientHeight);
    stage.camera.groundAt(ndcX, ndcY, out);
  },
  // Height-aware: squads and rings are drawn on the terrain, so they are picked where they appear.
  toScreen(x, z, out) {
    stage.camera.ndcOf(x, stage.terrain.heightAt(x, z), z, out);
    out.x = ((out.x + 1) / 2) * inputTarget.clientWidth;
    out.y = ((1 - out.y) / 2) * inputTarget.clientHeight;
  },
};
const picker = createPicker(squadTable, groundView, selection, LOCAL_PLAYER);
const selectionControl = createSelectionControl(
  squadTable,
  picker,
  selection,
  LOCAL_PLAYER,
  (id) => {
    const cam = stage.camera;
    const x = squadTable.centreX(id);
    const z = squadTable.centreZ(id);
    return (
      Math.abs(x - cam.centreX) <= cam.width / 2 && Math.abs(z - cam.centreZ) <= cam.groundDepth / 2
    );
  },
);
const ringSource = {
  get count() {
    return selection.size;
  },
  id: (i: number) => selection.at(i),
  x: (i: number) => squadTable.centreX(selection.at(i)),
  z: (i: number) => squadTable.centreZ(selection.at(i)),
  radius: (i: number) => {
    const id = selection.at(i);
    return (
      Math.max(
        squadTable.maxX[id]! - squadTable.minX[id]!,
        squadTable.maxZ[id]! - squadTable.minZ[id]!,
      ) /
        2 +
      1.5
    );
  },
};
selectionControl.onChooser((entries) => {
  overlapChooser.value = entries;
});
chooserActions.choose = (id) => selectionControl.chooseFromChooser(id, input.mapper.modes.multi);
chooserActions.dismiss = () => selectionControl.dismissChooser();
let ringsVersion = -1;
function syncRings(): void {
  stage.selection.update(ringSource);
  ringsVersion = selection.version;
}
const input = createInput(
  inputTarget,
  { hit: (p) => selectionControl.hit(p), hasSelection: () => selectionControl.hasSelection() },
  {
    onKind: (kind) => {
      cameraControl.setInputKind(kind);
      selectionControl.setInputKind(kind);
    },
    onModes: (modes) => {
      hudModes.value = { ...modes };
    },
  },
);

// Settings, key bindings and control groups (M4-T5). Storage may be unavailable; defaults then apply.
const storage = browserStorage();
const settings = loadSettings(storage);
cameraControl.setEdgeScroll(settings.edgeScroll);
hudSettings.value = { ...settings };
const bindings = createBindings();
loadBindings(bindings, storage);
const groups = createControlGroups(selection, squadTable, LOCAL_PLAYER, (x, z) =>
  cameraControl.handle({ type: 'cameraJump', point: { x, y: z } }),
);
// The art track's HUD panels: selected-squad info and the minimap (draw plus camera jump).
const mapSizeM = mapDef ? mapDef.cells * mapDef.cellM : 768;
const hudFeed = createHudFeed({
  table: squadTable,
  selection,
  mapWidthM: mapSizeM,
  mapDepthM: mapSizeM,
  localPlayer: LOCAL_PLAYER,
  abilities: (id) => {
    const kinds = unitCatalog?.units[squadTable.unitType[id] as number]?.abilities;
    return [ABILITY_NAMES[kinds?.[0] ?? 0] ?? null, ABILITY_NAMES[kinds?.[1] ?? 0] ?? null];
  },
  view: () => ({
    x: stage.camera.centreX,
    z: stage.camera.centreZ,
    w: stage.camera.width,
    d: stage.camera.groundDepth,
  }),
  jump: (x, z) => cameraControl.handle({ type: 'cameraJump', point: { x, y: z } }),
});
/** Short tick on an order where the Vibration API exists and the player turned haptics on. */
function buzz(): void {
  if (settings.haptics && typeof navigator.vibrate === 'function') navigator.vibrate(12);
}
const ORDER_INTENTS: ReadonlySet<string> = new Set([
  'contextCommand',
  'attackMove',
  'faceDrag',
  'paintPath',
  'stance',
  'formation',
  'ability',
]);
// Ids of the sim's stances and formations (sim/commands Stance, sim/nav/formation Formation).
const STANCE_KEYS = [
  'stanceAggressive',
  'stanceHold',
  'stanceSkirmish',
  'stancePassive',
] as const satisfies readonly ActionId[];
const FORMATION_KEYS = [
  'formationLine',
  'formationColumn',
  'formationWedge',
  'formationBlob',
  'formationRing',
] as const satisfies readonly ActionId[];
function togglePause(): void {
  bridge.setPaused(!(bridge.latest()?.paused ?? false));
}
function onAction(action: ActionId): void {
  const stance = (STANCE_KEYS as readonly ActionId[]).indexOf(action);
  if (stance >= 0) return input.bus.emit({ type: 'stance', id: stance });
  const formation = (FORMATION_KEYS as readonly ActionId[]).indexOf(action);
  if (formation >= 0) return input.bus.emit({ type: 'formation', id: formation });
  const group = /^group(Assign|Recall)([1-9])$/.exec(action);
  if (group) {
    const n = Number(group[2]);
    return input.bus.emit({ type: 'group', n, op: group[1] === 'Assign' ? 'assign' : 'recall' });
  }
  switch (action) {
    case 'ability1':
      input.bus.emit({ type: 'ability', id: 0 });
      break;
    case 'ability2':
      input.bus.emit({ type: 'ability', id: 1 });
      break;
    case 'attackMove':
      input.mapper.armAttackMove();
      break;
    case 'hold':
      holdSelected(orderContext);
      buzz();
      break;
    case 'deselect':
      selection.clear();
      break;
    case 'pause':
      togglePause();
      break;
    default:
      break; // jumpToAlert has no alerts to jump to yet.
  }
}
hudActions.toggleMode = (name) => input.mapper.toggleMode(name);
hudActions.deselect = () => selection.clear();
hudActions.hold = () => onAction('hold');
productionActions.train = (structure, unitType) =>
  input.bus.emit({ type: 'train', structure, unitType });
productionActions.cancel = (structure) => input.bus.emit({ type: 'cancelTrain', structure });
productionActions.rally = (structure) => {
  rallyFor = structure;
};
productionActions.seat = (player) => input.bus.emit({ type: 'seat', player });
abilityActions.use = (slot) => input.bus.emit({ type: 'ability', id: slot });
hudActions.zoom = (direction) => cameraControl.stepZoom(direction);
hudActions.setSetting = (name, on) => {
  settings[name] = on;
  if (name === 'edgeScroll') cameraControl.setEdgeScroll(on);
  saveSettings(settings, storage);
  hudSettings.value = { ...settings };
};
// Orders (M4-T4): intents become sim commands for the selected squads. The tracker remembers what
// was ordered so order lines and markers show at once, before the order round-trips.
const orderTracker = createOrderTracker();
const orderContext = {
  selection,
  tracker: orderTracker,
  toWorld: (p: { x: number; y: number }, out: { x: number; z: number }) =>
    groundView.toWorld(p.x, p.y, out),
  hit: (p: { x: number; y: number }) => selectionControl.hit(p),
  localPlayer: LOCAL_PLAYER,
  mapSize: () => stage.terrain.size,
  send: (command: Parameters<typeof bridge.order>[0]) => bridge.order(command),
};
const orderControl = createOrderControl(orderContext);
let ordersSelectionVersion = -1;
let ordersTrackerVersion = -1;
function syncOrderLines(): void {
  const lines = stage.orders;
  lines.begin();
  for (let s = 0; s < selection.size; s++) {
    const id = selection.at(s);
    const n = orderTracker.length(id);
    let x = squadTable.centreX(id);
    let z = squadTable.centreZ(id);
    for (let i = 0; i < n; i++) {
      const kind = orderTracker.kind(id, i);
      const tx = orderTracker.x(id, i);
      const tz = orderTracker.z(id, i);
      lines.segment(kind, x, z, tx, tz);
      lines.marker(kind, tx, tz);
      x = tx;
      z = tz;
    }
  }
  lines.end();
  ordersSelectionVersion = selection.version;
  ordersTrackerVersion = orderTracker.version;
}
const intentLog: Intent[] = [];
const projectToScreen = (x: number, z: number, out: { x: number; y: number }): void =>
  groundView.toScreen(x, z, out);
input.bus.subscribe((intent) => {
  if (intentLog.length >= 200) intentLog.shift();
  intentLog.push(intent);
  cameraControl.handle(intent);
  if (rallyFor >= 0 && (intent.type === 'selectAt' || intent.type === 'contextCommand')) {
    // The panel's Rally button armed a rally point: this tap sets it and is not a selection.
    const structure = rallyFor;
    rallyFor = -1;
    orderControl.handle({ type: 'rally', structure, point: intent.point });
    return;
  }
  selectionControl.handle(intent);
  if (
    intent.type === 'selectAt' ||
    intent.type === 'selectArea' ||
    intent.type === 'selectSimilar'
  ) {
    // Squads win a tap; a tap on empty ground next to one of the local player's structures
    // selects the structure (shown in the production panel) instead of clearing.
    if (selection.size > 0) {
      production.clear();
    } else if (intent.type === 'selectAt' && !intent.additive) {
      const id = production.pick(intent.point.x, intent.point.y, projectToScreen);
      if (id >= 0) production.select(id);
      else production.clear();
    }
  }
  if (intent.type === 'group') {
    if (intent.op === 'assign') groups.assign(intent.n);
    else if (intent.op === 'jump') groups.jump(intent.n);
    else groups.press(intent.n, performance.now());
    if (intent.op !== 'assign' && selection.size > 0) production.clear();
    return;
  }
  if (intent.type === 'seat') {
    if (intent.player === matchSetup.aiSeat) return; // the AI's seat is not yours to command
    localSeat = Math.max(0, Math.min(intent.player, 7));
    localSeatSignal.value = localSeat;
    selection.clear();
    production.clear();
    rallyFor = -1;
    jumpToSeat();
    return;
  }
  const hadSelection = selection.size > 0;
  orderControl.handle(intent);
  if (hadSelection && ORDER_INTENTS.has(intent.type)) buzz();
});
attachKeyboard({
  bindings,
  camera: cameraControl,
  hasSelection: () => selection.size > 0,
  onAction,
});
const syncInputViewport = (): void =>
  cameraControl.setViewport(inputTarget.clientWidth, inputTarget.clientHeight);
new ResizeObserver(syncInputViewport).observe(inputTarget);
syncInputViewport();
// Edge scroll needs the pointer position; it is off until Settings turns it on.
inputTarget.addEventListener('pointermove', (e) => {
  const r = inputTarget.getBoundingClientRect();
  cameraControl.setPointer(e.clientX - r.left, e.clientY - r.top);
});
inputTarget.addEventListener('pointerleave', () => cameraControl.clearPointer());

// `?debug` exposes the camera for tests and manual poking from the console.
if (params.has('debug')) {
  (window as unknown as { hostfall: unknown }).hostfall = {
    camera: stage.camera,
    stage,
    // Lets tests prove buffers change only when a snapshot is applied, whatever the frame rate.
    pause: () => {
      feedHeld = true;
    },
    step: () =>
      new Promise<void>((resolve) => {
        stepWaiter = resolve;
      }),
    bridge,
    // What the accessibility choices did: the palette in force, whether ambient motion is held
    // still, the first two seats' team colours (linear) and the overlay's zoom.
    accessibility: () => ({
      palette: activeTeamPalette(),
      calm: CALM_UNIFORM.value === 1,
      team: [0, 1].map((s) => TEAM_COLOURS[s]!.toArray()),
      zoom: overlayRoot?.style.getPropertyValue('--hf-ui-scale') ?? '',
    }),
    input: {
      intents: intentLog,
      mapper: input.mapper,
      camera: cameraControl,
      emit: (intent: Intent) => input.bus.emit(intent),
      groups: { size: (n: number) => groups.size(n) },
      settings: () => ({ ...settings }),
      bindings: { chords: (a: ActionId) => bindings.chords(a) },
      hold: () => holdSelected(orderContext),
      orders: {
        segments: () => stage.orders.segments,
        tracked: (id: number) => {
          const out: { kind: number; x: number; z: number }[] = [];
          for (let i = 0; i < orderTracker.length(id); i++)
            out.push({
              kind: orderTracker.kind(id, i),
              x: orderTracker.x(id, i),
              z: orderTracker.z(id, i),
            });
          return out;
        },
      },
      selection: {
        ids: () => Array.from({ length: selection.size }, (_, i) => selection.at(i)),
        squads: () =>
          Array.from(squadTable.active.subarray(0, squadTable.present), (id) => ({
            id,
            owner: squadTable.owner[id]!,
            type: squadTable.unitType[id]!,
            count: squadTable.count[id]!,
            x: squadTable.centreX(id),
            z: squadTable.centreZ(id),
          })),
        rings: () => stage.selection.count,
        toScreen: (x: number, z: number) => {
          const out = { x: 0, y: 0 };
          groundView.toScreen(x, z, out);
          return out;
        },
      },
    },
  };
}

function frame(now: number): void {
  cameraControl.update(now);
  hudFeed.onFrame();
  if (selection.version !== ringsVersion) syncRings();
  if (hudSelection.value !== selection.size) hudSelection.value = selection.size;
  if (selection.version !== ordersSelectionVersion || orderTracker.version !== ordersTrackerVersion)
    syncOrderLines();
  stage.selection.setFrame(lastSnapshotAt === 0 ? 0 : (now - lastSnapshotAt) / tickMs, now / 1000);
  stage.units.setFrame(lastSnapshotAt === 0 ? 0 : (now - lastSnapshotAt) / tickMs, now / 1000);
  stage.setTime(now / 1000);
  // The 30 fps cap skips the draw on alternate display frames (60 Hz screens; 120 Hz draws one in four).
  if (frameCap30 && now - lastRenderAt < 1000 / 30 - 4) {
    requestAnimationFrame(frame);
    return;
  }
  meter(now); // counts drawn frames, so the FPS readout is the real rate under the cap
  const dt = now - lastRenderAt;
  lastRenderAt = now;
  stage.render();
  if (
    governor &&
    lastSnapshotAt !== 0 &&
    !menuOpen.value &&
    now > GOVERNOR_WARMUP_MS &&
    dt < GOVERNOR_STALL_MS * 4
  ) {
    govFrames++;
    govTime += dt;
    if (govTime >= GOVERNOR_WINDOW_MS) {
      const avg = govTime / govFrames;
      if (avg < GOVERNOR_STALL_MS) {
        const change = governor.sample(avg, govTime);
        if (change) applyGovernor(change);
      }
      govFrames = 0;
      govTime = 0;
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Installable and offline (M9-T3).
registerOfflineWorker();
updateActions.accept = acceptUpdate;
fullscreenAvailable.value = fullscreenSupported();
fullscreenActions.toggle = () => void toggleFullscreen();

// A hidden page stops drawing by itself; the sim stops too, and resumes only if the player had
// not paused it already.
let pausedByHide = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    const state = bridge.latest();
    if (state && !state.paused) {
      bridge.setPaused(true);
      pausedByHide = true;
    }
  } else if (pausedByHide) {
    pausedByHide = false;
    bridge.setPaused(false);
  }
});

// Foldables (M9-T4): fold and unfold are a resize, never a reload. The match pauses for a moment
// while the screen changes shape (single-player), then resumes unless the player had paused it.
let pausedByFold = false;
const appRoot = document.getElementById('app');
if (appRoot) {
  watchFold(appRoot, () => {
    const state = bridge.latest();
    if (state && !state.paused && !pausedByFold) {
      bridge.setPaused(true);
      pausedByFold = true;
      setTimeout(() => {
        pausedByFold = false;
        // Hidden meanwhile: the visibility handler now owns the pause and resumes on return.
        if (document.hidden) pausedByHide = true;
        else bridge.setPaused(false);
      }, 600);
    }
  });
}
