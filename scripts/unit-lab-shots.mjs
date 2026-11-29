// Saves the Warden comparison shots from the unit lab: the four sheet views and the clips.
//
//   npm run build && node scripts/unit-lab-shots.mjs [--out docs/perf/art] [--base http://localhost:4173]
//
// Software GL in a container draws the same pixels as a GPU up to filtering: fine for the
// look, not for timing. PW_CHROMIUM_PATH points at a pre-installed Chromium.
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const out = resolve(flag('out', 'docs/perf/art'));
const rev = flag('rev', '4');
const only = flag('only', '');
let base = flag('base', '');
mkdirSync(out, { recursive: true });

let server;
if (!base) {
  const port = 4176;
  base = `http://localhost:${port}`;
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], {
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
const browser = await chromium.launch({
  executablePath,
  args: [
    '--no-sandbox',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});
const shots = [
  ['front', 'view=front&clip=idle&t=1'],
  ['side', 'view=side&clip=idle&t=1'],
  ['rear', 'view=rear&clip=idle&t=1'],
  ['raised', 'view=raised&clip=idle&t=1'],
  ['walk-side', 'view=side&clip=walk&t=0.4'],
  ['attack-side', 'view=side&clip=attack&t=0.55'],
  ['die-side', 'view=side&clip=die&t=0.7'],
  ['brace-front', 'view=front&clip=idle&stance=brace&t=1'],
  ['brace-side', 'view=side&clip=idle&stance=brace&t=1'],
  ['brace-attack', 'view=raised&clip=attack&stance=brace&t=0.5'],
  ['readable-raised', 'view=raised&clip=idle&team=readable&t=1'],
  ['l1-raised', 'view=raised&clip=idle&lod=1&t=1'],
  ['crowd-5000', 'view=raised&clip=walk&crowd=5000&t=3'],
];
try {
  for (const [name, query] of shots.filter(([n]) => !only || only.split(',').includes(n))) {
    const page = await browser.newPage({
      viewport: { width: 1500, height: 560 },
      deviceScaleFactor: 1,
    });
    page.on('pageerror', (e) => console.error('pageerror', e.message));
    page.on('console', (m) => m.type() === 'error' && console.error('console', m.text()));
    await page.goto(`${base}/unit-lab/?${query}&v=${rev}`);
    await page.waitForFunction(() => document.getElementById('stats')?.textContent, null, {
      timeout: 30000,
    });
    await page.waitForTimeout(800);
    await page.locator('#panes').screenshot({ path: `${out}/warden-v${rev}-${name}.png` });
    await page.addStyleTag({ content: '.tag{display:none}' });
    await page.locator('#view').screenshot({ path: `${out}/live-v${rev}-${name}.png` });
    await page.close();
    console.log('saved', name);
  }
  // Comparison board: the four sheet panels (top) over the live unit in the same four views.
  const sheet = readFileSync(resolve('docs/art/faction-turnarounds/halden-wardens.png')).toString(
    'base64',
  );
  const live = (n) => readFileSync(`${out}/live-v${rev}-${n}.png`).toString('base64');
  const quad = (x, y) =>
    `<div class="q" style="background:url(data:image/png;base64,${sheet}) -${x / 2}px -${y / 2}px / 768px 512px no-repeat"></div>`;
  const img = (n) => `<img src="data:image/png;base64,${live(n)}" />`;
  const html = `<style>body{margin:0;background:#10151c;color:#ece4cf;font:14px system-ui}
    .g{display:grid;grid-template-columns:repeat(4,384px);gap:4px;padding:4px}
    .q{width:384px;height:256px}img{width:384px;height:256px;object-fit:cover}
    h2{margin:6px 8px;font:13px system-ui;letter-spacing:.1em;text-transform:uppercase}</style>
    <h2>Reference sheet: front, side, rear, raised</h2>
    <div class="g">${quad(0, 0)}${quad(768, 0)}${quad(0, 512)}${quad(768, 512)}</div>
    <h2>Procedural unit in the game renderer: front, side, rear, raised</h2>
    <div class="g">${['front', 'side', 'rear', 'raised'].map(img).join('')}</div>`;
  const board = await browser.newPage({ viewport: { width: 1576, height: 600 } });
  await board.setContent(html);
  await board.screenshot({ path: `${out}/warden-v${rev}-compare-four-views.png`, fullPage: true });
  // The live canvases were only inputs to the board.
  if (!args.includes('--keep-live'))
    for (const f of readdirSync(out)) if (f.startsWith('live-')) rmSync(`${out}/${f}`);
} finally {
  await browser.close();
  server?.kill();
}
