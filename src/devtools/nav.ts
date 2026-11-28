import '../ui/theme.css';
import { CellClass, MAPS } from '../data/maps';
import { createSim, stepSim } from '../sim/core';
import { buildNavGrid } from '../sim/nav/grid';
import {
  DIR_X,
  DIR_Z,
  FIELD_GOAL,
  FIELD_NONE,
  FieldState,
  FIELD_SLOTS,
} from '../sim/nav/flowField';
import { createMovement, registerMovement, SQUAD_NEED } from '../sim/nav/movement';
import { pathLength, pathStatus, pathX, pathZ, PathStatus } from '../sim/nav/pathfinder';
import { setupMarch } from '../sim/scenarios/march';
import { setupSwarm } from '../sim/scenarios/swarm';

/**
 * Navigation debug view (docs/07 M3-T6): a top-down 2D picture of what the nav layer is doing,
 * for developers. `/nav/?map=choke-points&scene=swarm&soldiers=3000`. Layers: grid (cell
 * class), clearance (cells too narrow for a squad), paths (waypoints of each squad's path),
 * fields (flow field arrows), squads. The sim runs on the main thread here, which is fine for
 * a tool that is not the game.
 */

const params = new URLSearchParams(location.search);
const map = MAPS.find((m) => m.id === params.get('map')) ?? MAPS[0]!;
const scene = params.get('scene') === 'march' ? 'march' : 'swarm';
const soldiers = Math.min(16300, Math.max(100, Number(params.get('soldiers') ?? 3000) || 3000));

const mapM = map.cells * map.cellM;
const mapQ = mapM * 256;
const grid = buildNavGrid(map);
const sim = createSim({ seed: 1, mapX: mapQ, mapZ: mapQ });
const mv = createMovement(grid, 16384);
registerMovement(sim, mv);
(scene === 'march' ? setupMarch : setupSwarm)(sim, mv, soldiers, mapM);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const bar = document.getElementById('bar') as HTMLElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const px = canvas.width / mapQ; // canvas pixels per Q8 unit

const layers = { grid: true, clearance: false, paths: true, fields: true, squads: true };
type Layer = keyof typeof layers;
let paused = false;

for (const name of Object.keys(layers) as Layer[]) {
  const b = document.createElement('button');
  b.className = 'hf-button';
  b.textContent = name;
  b.setAttribute('aria-pressed', String(layers[name]));
  b.onclick = () => {
    layers[name] = !layers[name];
    b.setAttribute('aria-pressed', String(layers[name]));
    drawBase();
  };
  bar.append(b);
}
const pause = document.createElement('button');
pause.className = 'hf-button';
pause.textContent = 'pause';
pause.setAttribute('aria-pressed', 'false');
pause.onclick = () => {
  paused = !paused;
  pause.setAttribute('aria-pressed', String(paused));
};
bar.append(pause);
for (const m of MAPS) {
  const a = document.createElement('a');
  a.className = 'hf-button';
  a.textContent = m.id;
  a.href = `?map=${m.id}&scene=${scene}&soldiers=${soldiers}`;
  bar.append(a);
}
const stats = document.createElement('span');
stats.id = 'stats';
bar.append(stats);

const CLASS_COLOUR: Record<number, string> = {
  [CellClass.Open]: '#3b4a38',
  [CellClass.Rough]: '#6b5c3a',
  [CellClass.Blocked]: '#15181c',
  [CellClass.Cover]: '#2f6b46',
};

const base = document.createElement('canvas');
base.width = canvas.width;
base.height = canvas.height;
const bctx = base.getContext('2d') as CanvasRenderingContext2D;

/** The grid and clearance layers change only when toggled, so they are drawn once. */
function drawBase(): void {
  bctx.fillStyle = '#111418';
  bctx.fillRect(0, 0, base.width, base.height);
  const n = grid.cells;
  const s = base.width / n;
  const clearance = mv.pathfinder.clearance;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const c = z * n + x;
      if (layers.grid) {
        bctx.fillStyle = CLASS_COLOUR[grid.cls[c] as number] ?? '#000';
        bctx.fillRect(x * s, z * s, s + 0.5, s + 0.5);
      }
      if (
        layers.clearance &&
        grid.cls[c] !== CellClass.Blocked &&
        (clearance[c] as number) < SQUAD_NEED
      ) {
        bctx.fillStyle = 'rgb(220 80 60 / 55%)';
        bctx.fillRect(x * s, z * s, s + 0.5, s + 0.5);
      }
    }
  }
}

function drawFields(): void {
  const f = mv.flow;
  const n = grid.cells;
  const s = canvas.width / n;
  ctx.strokeStyle = 'rgb(120 200 255 / 80%)';
  ctx.lineWidth = 1;
  for (let slot = 0; slot < FIELD_SLOTS; slot++) {
    if (f.state[slot] !== FieldState.Ready || (f.refs[slot] as number) === 0) continue;
    const baseIndex = slot * n * n;
    ctx.beginPath();
    for (let z = 2; z < n; z += 8) {
      for (let x = 2; x < n; x += 8) {
        const d = f.dir[baseIndex + z * n + x] as number;
        if (d === FIELD_NONE || d === FIELD_GOAL) continue;
        const cx = (x + 0.5) * s;
        const cz = (z + 0.5) * s;
        ctx.moveTo(cx, cz);
        ctx.lineTo(cx + (DIR_X[d] as number) * s * 4, cz + (DIR_Z[d] as number) * s * 4);
      }
    }
    ctx.stroke();
  }
}

function drawPaths(): void {
  const w = sim.world;
  const pf = mv.pathfinder;
  ctx.strokeStyle = 'rgb(255 220 90 / 85%)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < w.squadOrderLen; i++) {
    const id = w.squadOrder[i] as number;
    const h = w.squads.pathHandle[id] as number;
    if (h < 0 || pathStatus(pf, h) !== PathStatus.Ready) continue;
    ctx.moveTo((w.squads.centreX[id] as number) * px, (w.squads.centreZ[id] as number) * px);
    for (let k = pf.cursor[h] as number; k < pathLength(pf, h); k++) {
      ctx.lineTo(pathX(pf, h, k) * px, pathZ(pf, h, k) * px);
    }
  }
  ctx.stroke();
}

function drawSquads(): void {
  const w = sim.world;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < w.squadOrderLen; i++) {
    const id = w.squadOrder[i] as number;
    ctx.fillRect(
      (w.squads.centreX[id] as number) * px - 2,
      (w.squads.centreZ[id] as number) * px - 2,
      4,
      4,
    );
  }
}

function draw(): void {
  ctx.drawImage(base, 0, 0);
  if (layers.fields) drawFields();
  if (layers.paths) drawPaths();
  if (layers.squads) drawSquads();
  stats.textContent = `tick ${sim.world.tick} · ${sim.world.squadOrderLen} squads · paths free ${mv.pathfinder.freeCount}`;
}

drawBase();
let last = performance.now();
let acc = 0;
function frame(now: number): void {
  acc += now - last;
  last = now;
  if (!paused) {
    let ticks = 0;
    while (acc >= 50 && ticks < 4) {
      stepSim(sim);
      acc -= 50;
      ticks++;
    }
    if (ticks === 4) acc = 0;
  } else acc = 0;
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
