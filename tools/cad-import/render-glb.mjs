// Renders a GLB from the sheet's four angles and puts it beside the reference sheet, for the refinement loop.
//   node render-glb.mjs model.glb sheet.png out.jpg [--tilt 28]
// Software GL: fine for looking, not for timing.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { chromium } from '@playwright/test';

const [glbArg, sheetArg, outArg] = process.argv.slice(2);
const repo = resolve(dirname(new URL(import.meta.url).pathname), '../..');
const glb = readFileSync(resolve(glbArg));
const html = `<!doctype html><body style="margin:0"><canvas id=c width=768 height=512></canvas>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
r.setSize(768, 512, false); r.setClearColor(0xe9dacb);
r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0xb8a58c, 2.3));
const sun = new THREE.DirectionalLight(0xfff2dd, 0.9); sun.position.set(-3, 6, 5); scene.add(sun);
const fill = new THREE.DirectionalLight(0xdde8ff, 0.7); fill.position.set(4, 3, -2); scene.add(fill);
const g = (await new GLTFLoader().loadAsync('/model.glb')).scene; scene.add(g);
const box = new THREE.Box3().setFromObject(g); const ctr = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3());
const cam = new THREE.PerspectiveCamera(22, 768 / 512, 0.1, 500);
const dist = Math.max(size.y * 1.08, size.x * 0.7 * 1.5, size.z * 0.7 * 1.5) / (2 * Math.tan(11 * Math.PI / 180));
const views = { front: [0, 0.0], side: [${process.env.SIDE_FLIP ? -90 : 90}, 0.0], back: [180, 0.0], raised: [38, 0.52] };
window.shot = (name) => {
  const [az, el] = views[name]; const a = az * Math.PI / 180;
  cam.position.set(ctr.x + Math.sin(a) * Math.cos(el) * dist, ctr.y + Math.sin(el) * dist * 0.9, ctr.z + Math.cos(a) * Math.cos(el) * dist);
  cam.lookAt(ctr.x, ctr.y - size.y * 0.02, ctr.z); r.render(scene, cam); return c.toDataURL('image/jpeg', 0.9);
};
window.ready = true;
</script></body>`;
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html' };
const srv = createServer((q, s) => {
  const u = q.url.split('?')[0];
  if (u === '/') return s.writeHead(200, { 'content-type': 'text/html' }).end(html);
  if (u === '/model.glb') return s.writeHead(200, { 'content-type': 'model/gltf-binary' }).end(glb);
  if (u.startsWith('/three/')) {
    try {
      const b = readFileSync(resolve(repo, 'node_modules/three', u.slice(7)));
      return s
        .writeHead(200, { 'content-type': types[extname(u)] ?? 'application/octet-stream' })
        .end(b);
    } catch {
      /* fall through */
    }
  }
  s.writeHead(404).end();
});
await new Promise((r) => srv.listen(0, r));
const port = srv.address().port;
const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  args: [
    '--no-sandbox',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});
const page = await browser.newPage({ viewport: { width: 768, height: 512 } });
page.on('pageerror', (e) => console.error('page', e.message));
await page.goto(`http://localhost:${port}/`);
await page.waitForFunction('window.ready === true', null, { timeout: 60000 });
const shots = [];
for (const v of ['front', 'side', 'back', 'raised'])
  shots.push(await page.evaluate((n) => window.shot(n), v));
await browser.close();
srv.close();
// compose: 2x2 render on the right of the reference sheet (same panel order)
const tmp = resolve(outArg + '.parts.json');
writeFileSync(tmp, JSON.stringify(shots));
const py = `
import json, base64, io, sys
from PIL import Image
shots = json.load(open(sys.argv[1]))
sheet = Image.open(sys.argv[2]).convert('RGB')
W, H = sheet.size
ren = Image.new('RGB', (W, H), (233, 218, 203))
for i, s in enumerate(shots):
    im = Image.open(io.BytesIO(base64.b64decode(s.split(',')[1]))).convert('RGB').resize((W // 2, H // 2))
    ren.paste(im, ((i % 2) * W // 2, (i // 2) * H // 2))
out = Image.new('RGB', (W * 2, H))
out.paste(sheet, (0, 0)); out.paste(ren, (W, 0))
out = out.resize((W * 2 * 2 // 3, H * 2 // 3), Image.LANCZOS)
out.save(sys.argv[3], quality=88)
`;
(await import('node:child_process')).execFileSync('python3', [
  '-c',
  py,
  tmp,
  resolve(sheetArg),
  resolve(outArg),
]);
(await import('node:fs')).unlinkSync(tmp);
console.log('wrote', outArg);
