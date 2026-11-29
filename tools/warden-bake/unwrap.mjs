// Unwraps the Warden L0 rest geometry into one non-overlapping UV atlas with xatlas.
// node unwrap.mjs <low.json> <unwrap.json>
// Output: atlas size, `xref` (original vertex of each new vertex), new indices, uvs (0 to 1).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Api } = await import(new URL('./node_modules/xatlasjs/dist/node/api.mjs', import.meta.url));
const createXAtlasModule = require('xatlasjs/dist/node/xatlas.js');
const [, , inp, out] = process.argv;
const low = JSON.parse(readFileSync(inp, 'utf8'));

const XAtlas = Api(createXAtlasModule);
const api = await new Promise((resolve) => {
  const a = new XAtlas(
    () => resolve(a),
    () => require.resolve('xatlasjs/dist/node/xatlas.wasm'),
    null,
  );
});
api.createAtlas();
api.addMesh(
  Uint16Array.from(low.indices),
  Float32Array.from(low.positions),
  Float32Array.from(low.normals),
  null,
  'low',
  true,
  false,
);
const atlas = api.generateAtlas(
  { maxIterations: 4 },
  { padding: 4, texelsPerUnit: 0, createImage: false },
);
const mesh = atlas.meshes[0];
const w = atlas.width;
const h = atlas.height;
// coords1 holds u, v per new vertex, already 0 to 1.
const c1 = mesh.vertex.coords1;
const uvs = new Array(mesh.vertexCount * 2);
for (let i = 0; i < mesh.vertexCount; i++) {
  uvs[i * 2] = c1[i * 2];
  uvs[i * 2 + 1] = c1[i * 2 + 1];
}
writeFileSync(
  out,
  JSON.stringify({
    width: w,
    height: h,
    xref: Array.from(mesh.oldIndexes),
    indices: Array.from(mesh.index),
    uvs,
  }),
);
console.log(
  `atlas ${w} x ${h}, vertices ${low.positions.length / 3} -> ${mesh.vertexCount}, ` +
    `triangles ${mesh.index.length / 3}, ${atlas.texelsPerUnit.toFixed(0)} texels per metre`,
);
