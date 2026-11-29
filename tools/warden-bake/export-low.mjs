// Writes the rest-pose geometry of Warden revision 9 (L0) to JSON for the bake.
// Run from the repo root: node tools/warden-bake/export-low.mjs <out.json>
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { buildWarden } = await server.ssrLoadModule('/src/render/units/procedural/warden.ts');
  const { buildRigLow } = await server.ssrLoadModule('/src/render/units/procedural/wardenLow.ts');
  const a = buildWarden(0, 'carry', 'sheet', 9);
  const rig = buildRigLow('sheet');
  writeFileSync(
    process.argv[2],
    JSON.stringify({
      positions: Array.from(a.positions),
      normals: Array.from(a.normals),
      indices: Array.from(a.indices),
      colours: Array.from(a.colours),
      surf: Array.from(a.surf),
      roles: rig.roles,
    }),
  );
  console.log('verts', a.vertexCount, 'tris', a.indices.length / 3);
} finally {
  await server.close();
}
