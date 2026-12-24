// Lays a model drawn standing up (face toward +z) down on the ground, face up: rotates -90 degrees about x and drops it to y = 0.
// Usage: node lay-flat.mjs in.glb out.glb     (for flat pickups such as the Kilnborn Core, drawn face-on on its sheet)
import { NodeIO } from '@gltf-transform/core';
const [inPath, outPath] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(inPath);
let minY = Infinity;
const prims = doc
  .getRoot()
  .listMeshes()
  .flatMap((m) => m.listPrimitives());
for (const p of prims) {
  for (const name of ['POSITION', 'NORMAL']) {
    const acc = p.getAttribute(name);
    const a = acc.getArray();
    for (let i = 0; i < a.length; i += 3) {
      const y = a[i + 1],
        z = a[i + 2];
      a[i + 1] = z; // (x, y, z) -> (x, z, -y): +z (the face) points up
      a[i + 2] = -y;
    }
    acc.setArray(a);
  }
  const pos = p.getAttribute('POSITION').getArray();
  for (let i = 1; i < pos.length; i += 3) minY = Math.min(minY, pos[i]);
}
for (const p of prims) {
  const acc = p.getAttribute('POSITION');
  const a = acc.getArray();
  for (let i = 1; i < a.length; i += 3) a[i] -= minY;
  acc.setArray(a);
}
await io.write(outPath, doc);
console.log('laid flat', outPath);
