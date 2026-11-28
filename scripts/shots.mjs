// Saves the fixed views of the `vista` bench scene to shots/ (git-ignored):
// Close, Battle, Theatre and Strategic zoom on Low and High.
//
//   npm run build && npm run shots [-- --out shots/after --base http://localhost:4173]
//   Options: --quality, --zoom, --factions skein,kilnborn (army 0, army 1), --soldiers 10000, --neutral (team colour removed), --models sample (imported unit models), --name <suffix>
//
// Without --base it serves dist/ with `vite preview`. PW_CHROMIUM_PATH points at a
// pre-installed Chromium (the same variable playwright.config.ts reads). Software GL in a
// container draws the same pixels as a GPU up to filtering, so shots from a container are
// emulated: fine for the look, not for timing.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const out = resolve(flag('out', 'shots'));
const qualities = flag('quality', 'low,medium,high').split(',');
const zooms = flag('zoom', 'close,battle,theatre,strategic').split(',');
const factions = flag('factions', '');
const neutral = args.includes('--neutral');
const models = flag('models', '');
const soldiers = Number(flag('soldiers', 10000));
const width = Number(flag('width', 1280));
const height = Number(flag('height', 720));
let base = flag('base', '');
mkdirSync(out, { recursive: true });

let server;
if (!base) {
  const port = 4175;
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
  args: executablePath ? ['--no-sandbox'] : [],
});
try {
  for (const quality of qualities) {
    for (const zoom of zooms) {
      const page = await browser.newPage({ viewport: { width, height } });
      // time= freezes animation and cloud drift; the long run keeps the scene drawing.
      const query = `scene=vista&soldiers=${soldiers}&quality=${quality}&zoom=${zoom}&time=5&dpr=1&seconds=120&warmup=0.5${factions ? `&factions=${factions}` : ''}${neutral ? '&neutral=1' : ''}${models ? `&models=${models}` : ''}`;
      await page.goto(`${base}/bench/?${query}`);
      await page.waitForFunction(() => window.hostfallBench?.status === 'running', undefined, {
        timeout: 120_000,
      });
      await page.addStyleTag({ content: '.bench-panel{display:none!important}' });
      await page.waitForTimeout(quality === 'low' ? 1500 : 6000);
      const file = `${out}/${zoom}-${quality}${flag('name', '') ? `-${flag('name', '')}` : ''}.png`;
      await page.screenshot({ path: file });
      console.log(file);
      await page.close();
    }
  }
} finally {
  await browser.close();
  server?.kill();
}
