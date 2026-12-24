// Writes a kit-built static model (src/render/units/procedural/*) as a GLB with vertex colours, for the unit lab.
// Usage: npx tsx tools/cad-import/export-kit-model.ts fieldBattery out.glb
import { Document, NodeIO } from '@gltf-transform/core';
import type { UnitAsset } from '../../src/render/units/vat';
import { buildFieldBattery } from '../../src/render/units/procedural/fieldBattery';

const [name, out] = process.argv.slice(2);
const builders: Record<string, () => UnitAsset> = {
  fieldBattery: buildFieldBattery,
};
const asset = builders[name!]!();
const doc = new Document();
const buf = doc.createBuffer();
const lin = (c: number): number => Math.pow(c, 2.2);
const colours = new Float32Array(asset.vertexCount * 4);
for (let i = 0; i < asset.vertexCount; i++) {
  colours[i * 4] = lin(asset.colours[i * 3]!);
  colours[i * 4 + 1] = lin(asset.colours[i * 3 + 1]!);
  colours[i * 4 + 2] = lin(asset.colours[i * 3 + 2]!);
  colours[i * 4 + 3] = 1;
}
const mat = doc.createMaterial(name!).setRoughnessFactor(0.75).setMetallicFactor(0);
const prim = doc
  .createPrimitive()
  .setIndices(
    doc.createAccessor().setType('SCALAR').setArray(Uint16Array.from(asset.indices)).setBuffer(buf),
  )
  .setAttribute(
    'POSITION',
    doc.createAccessor().setType('VEC3').setArray(asset.positions).setBuffer(buf),
  )
  .setAttribute(
    'NORMAL',
    doc.createAccessor().setType('VEC3').setArray(asset.normals).setBuffer(buf),
  )
  .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(colours).setBuffer(buf))
  .setMaterial(mat);
doc
  .createScene(name!)
  .addChild(doc.createNode(name!).setMesh(doc.createMesh(name!).addPrimitive(prim)));
await new NodeIO().write(out!, doc);
console.log(name, 'triangles', asset.indices.length / 3);
