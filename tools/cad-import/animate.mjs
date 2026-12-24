// Adds pivots and keyframe clips to a built GLB, from the "motion" block of a model.json.
//   node animate.mjs in.glb out.glb model.json
// motion: { pivots: { node: [x, y, z] mm in CAD axes },
//           clips: [{ name, tracks: [{ node, rotate: 'x'|'y'|'z' (glTF axes), times: [s], degrees: [..] }
//                                   | { node, scale: [[x,y,z] per key], times }
//                                   | { node, move: [dx, dy, dz] mm CAD axes per key, times: [s], k: [0..1 per key] }] }] }
// A pivot moves the node's origin to that point (mesh re-centred), so rotation turns about it.
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';

const [inPath, outPath, cfgPath] = process.argv.slice(2);
const motion = JSON.parse(readFileSync(cfgPath, 'utf8')).motion;
const io = new NodeIO();
const doc = await io.read(inPath);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const nodes = new Map(root.listNodes().map((n) => [n.getName(), n]));
const glb = (p) => [p[0] * 0.001, p[2] * 0.001, -p[1] * 0.001];
const base = new Map();
for (const [name, pv] of Object.entries(motion.pivots ?? {})) {
  const node = nodes.get(name);
  if (!node) throw new Error('no node ' + name);
  const p = glb(pv);
  for (const prim of node.getMesh().listPrimitives()) {
    const acc = prim.getAttribute('POSITION');
    const a = acc.getArray().slice();
    for (let i = 0; i < a.length; i += 3) for (let j = 0; j < 3; j++) a[i + j] -= p[j];
    acc.setArray(a);
  }
  node.setTranslation(p);
  base.set(name, p);
}
const acc = (arr, type) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
for (const clip of motion.clips ?? []) {
  const anim = doc.createAnimation(clip.name);
  for (const tr of clip.tracks) {
    const node = nodes.get(tr.node);
    if (!node) throw new Error('no node ' + tr.node);
    const times = new Float32Array(tr.times);
    let out, path, type;
    if (tr.rotate) {
      path = 'rotation';
      type = 'VEC4';
      out = new Float32Array(tr.degrees.length * 4);
      tr.degrees.forEach((d, i) => {
        const h = (d * Math.PI) / 360;
        const s = Math.sin(h);
        out.set(
          [
            tr.rotate === 'x' ? s : 0,
            tr.rotate === 'y' ? s : 0,
            tr.rotate === 'z' ? s : 0,
            Math.cos(h),
          ],
          i * 4,
        );
      });
    } else if (tr.scale) {
      path = 'scale';
      type = 'VEC3';
      out = new Float32Array(tr.scale.length * 3);
      tr.scale.forEach((v, i) => out.set(v, i * 3));
    } else {
      path = 'translation';
      type = 'VEC3';
      const b = base.get(tr.node) ?? [0, 0, 0];
      const d = glb(tr.move);
      out = new Float32Array(tr.k.length * 3);
      tr.k.forEach((k, i) => out.set([b[0] + d[0] * k, b[1] + d[1] * k, b[2] + d[2] * k], i * 3));
    }
    const sampler = doc
      .createAnimationSampler()
      .setInput(acc(times, 'SCALAR'))
      .setOutput(acc(out, type))
      .setInterpolation('LINEAR');
    anim
      .addSampler(sampler)
      .addChannel(
        doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler),
      );
  }
}
await io.write(outPath, doc);
console.log('animated', outPath, (motion.clips ?? []).map((c) => c.name).join(','));
