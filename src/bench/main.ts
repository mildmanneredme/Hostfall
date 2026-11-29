import '../ui/theme.css';
import '../app/style.css';
import { createSimBridge } from '../app/simBridge';
import { createStage } from '../render/stage';
import { TEAM_COLOURS } from '../render/materials/unitMaterial';
import { forceLodThresholds } from '../render/units/lod';
import { UNIT_TYPES } from '../render/units/unitTypes';
import { MAPS } from '../data/maps';
import { LIVE_SCENES, parseBenchParams } from './params';
import { startBench, type BenchResult } from './run';
import { createScene } from './scenes';

/** What tests and scripts read from `window.hostfallBench`. */
interface BenchState {
  status: 'idle' | 'warmup' | 'running' | 'done';
  result?: BenchResult;
}

const params = parseBenchParams(location.search);
const state: BenchState = { status: 'idle' };
(window as unknown as { hostfallBench: BenchState }).hostfallBench = state;

// `neutral=1`: every owner draws the same grey (the uniform array is shared by all unit materials).
if (params.neutral) for (const colour of TEAM_COLOURS) colour.set(0.3, 0.3, 0.3);

const stageRoot = document.getElementById('stage');
const overlayRoot = document.getElementById('overlay');
if (!stageRoot || !overlayRoot) throw new Error('Missing #stage or #overlay in bench/index.html');

// Live scenes (march, swarm) run on the worker sim, which needs a map; scripted scenes keep the
// placeholder terrain unless `map=` names one.
const mapDef = LIVE_SCENES.includes(params.scene)
  ? (MAPS.find((m) => m.id === params.map) ?? MAPS[0])
  : MAPS.find((m) => m.id === params.map);
const stage = createStage(
  stageRoot,
  mapDef,
  params.water === undefined ? {} : { waterLevel: params.water },
);
stage.setQuality(params.quality, params.dpr);
// `models=sample` loads the sample unit manifest before the run starts (see `ready`);
// `models=warden` swaps the procedural Halden Warden (docs/art/procedural-unit-plan.md) in for
// the Compact shield-infantry type, to measure it in a clash. Its code loads only on request.
const modelsReady =
  params.models === 'sample'
    ? stage.loadModels('../assets/units/sample-manifest.json')
    : params.models === 'warden'
      ? import('../render/units/procedural/warden').then(({ buildWardenSet }) => {
          stage.units.setUnitAssets(
            UNIT_TYPES.findIndex((t) => t.name === 'compact-shield'),
            buildWardenSet(),
          );
        })
      : Promise.resolve(undefined);
if (params.lod !== undefined) stage.units.setLodThresholds(forceLodThresholds(params.lod));
const scene = createScene(
  params.scene,
  params.soldiers,
  stage.terrain.size,
  params.zoom,
  params.factions,
);

const bridge = scene.live
  ? createSimBridge({
      seed: 1,
      soldiers: params.soldiers,
      mapId: mapDef?.id ?? '',
      scenario: params.scene === 'swarm' ? 'swarm' : 'march',
    })
  : undefined;

const panel = document.createElement('div');
panel.className = 'bench-panel hf-panel';
overlayRoot.appendChild(panel);

function line(text: string, testId?: string): HTMLElement {
  const el = document.createElement('div');
  el.textContent = text;
  if (testId) el.dataset['testid'] = testId;
  return el;
}

function showStatus(text: string): void {
  panel.replaceChildren(
    line(`bench · ${params.scene} · ${scene.soldiers} soldiers · ${params.quality}`),
    line(text, 'bench-status'),
  );
}

function download(result: BenchResult): void {
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hostfall-bench-${result.params.scene}-${result.params.quality}-${result.startedAt.replace(/[:.]/g, '-')}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fixed(n: number, digits = 1): string {
  return n.toFixed(digits);
}

function showResult(result: BenchResult): void {
  const m = result.measured;
  const rows: [string, string][] = [
    ['frames', `${m.frames} in ${fixed(m.seconds)} s (${fixed(m.fps)} fps)`],
    [
      'frame ms',
      `avg ${fixed(m.frameMs.mean)} · p50 ${fixed(m.frameMs.p50)} · p95 ${fixed(m.frameMs.p95)} · p99 ${fixed(m.frameMs.p99)} · max ${fixed(m.frameMs.max)}`,
    ],
    [
      'cpu ms',
      `avg ${fixed(m.cpuMs.mean, 2)} · p99 ${fixed(m.cpuMs.p99, 2)} · max ${fixed(m.cpuMs.max, 2)}`,
    ],
    ['snapshot ms', `avg ${fixed(m.snapshotMs.mean, 2)} · max ${fixed(m.snapshotMs.max, 2)}`],
    ['draw calls', `avg ${fixed(m.drawCalls.mean)} · max ${m.drawCalls.max}`],
    ['triangles', `avg ${Math.round(m.triangles.mean)} · max ${m.triangles.max}`],
    ['drawn soldiers', `avg ${Math.round(m.drawnSoldiers.mean)} · max ${m.drawnSoldiers.max}`],
    [
      'frames per LOD',
      `L0 ${m.lodFrames[0]} · L1 ${m.lodFrames[1]} · L2 ${m.lodFrames[2]} · L3 ${m.lodFrames[3]}`,
    ],
    [
      'heap',
      m.heapMB
        ? `${fixed(m.heapMB.start)} to ${fixed(m.heapMB.end)} MB`
        : 'not available in this browser',
    ],
    ['gpu', result.environment.gpu ?? 'not exposed'],
  ];
  const table = document.createElement('table');
  table.dataset['testid'] = 'bench-table';
  for (const [k, v] of rows) {
    const tr = table.insertRow();
    tr.insertCell().textContent = k;
    tr.insertCell().textContent = v;
  }
  const download_ = document.createElement('button');
  download_.className = 'hf-button';
  download_.textContent = 'Download JSON';
  download_.dataset['testid'] = 'bench-download';
  download_.addEventListener('click', () => download(result));
  const again = document.createElement('button');
  again.className = 'hf-button';
  again.textContent = 'Run again';
  again.addEventListener('click', () => location.reload());
  const json = document.createElement('pre');
  json.dataset['testid'] = 'bench-json';
  json.textContent = JSON.stringify(result);
  json.hidden = true;
  const notes = document.createElement('div');
  notes.className = 'bench-notes';
  notes.textContent = result.notes.join(' ');
  panel.replaceChildren(
    line(`bench · ${params.scene} · ${scene.soldiers} soldiers · ${params.quality}`),
    line('done', 'bench-status'),
    table,
    download_,
    again,
    notes,
    json,
  );
}

function run(): void {
  state.status = 'warmup';
  showStatus('warming up…');
  const handle = startBench(
    params,
    scene,
    stage,
    (p) => {
      state.status = p.phase;
      showStatus(`${p.phase} ${fixed(p.elapsed)} / ${fixed(p.total)} s · ${p.fps} fps`);
    },
    bridge,
  );
  void handle.done.then((result) => {
    state.status = 'done';
    state.result = result;
    showResult(result);
  });
}

if (params.autostart) {
  // High's post chain loads lazily; measure with it in place, not the interim Medium pass.
  showStatus('loading…');
  void Promise.all([stage.postReady(), modelsReady]).then(run);
} else {
  showStatus('ready');
  const start = document.createElement('button');
  start.className = 'hf-button';
  start.textContent = 'Start';
  start.dataset['testid'] = 'bench-start';
  start.addEventListener('click', () => {
    start.remove();
    run();
  });
  panel.appendChild(start);
}
