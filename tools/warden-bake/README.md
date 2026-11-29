# Warden bake

Offline tools that bake the Hyper3D Warden onto the game's L0 mesh (revision 10, lab only). Not part of
the game build. See `docs/perf/art/warden/hyper3d.md` for what each step does and what it costs.

```
cd tools/warden-bake && npm install            # installs xatlasjs, three-mesh-bvh, gltf-transform, pngjs
node export-low.mjs ../../low.json            # from the repo root context (it starts Vite to read the TS recipe)
node unwrap.mjs low.json unwrap.json
node emit-unwrap.mjs unwrap.json ../../src/devtools/wardenUnwrap.ts
FIT='{"torso":...}' node align-hi.mjs hyper3d.glb aligned.json
node bake.mjs --low low.json --unwrap unwrap.json --aligned aligned.json --hi hyper3d.glb \
  --sheet ../../docs/art/faction-turnarounds/halden-wardens.png --out out/
```

`FIT` is the bounding boxes of the game mesh's torso, head and shield (`export-low.mjs` writes the data;
the boxes used are in `docs/perf/art/warden/hyper3d.md`). The full Hyper3D export is not in the repo.

## Low-fi Warden (lab version 12)

`lofi.mjs` builds the static low-fi mesh straight from the Hyper3D export in one run. It does not use the
game mesh, `export-low.mjs`, `unwrap.mjs` or `align-hi.mjs`:

```
node lofi.mjs --hi hyper3d.glb --sheet ../../docs/art/faction-turnarounds/halden-wardens.png --out out/ \
  --flags Regularize,Prune --sliver 8 --tpu 360
cp out/warden-lofi.glb ../../src/devtools/assets/
```

Defaults: 800 triangle target, 6 cm cage, 10 cm reach, colour exposure 1.25. See
`docs/perf/art/warden/hyper3d.md` for what it does and where it falls short.

The cleaner version (lab version 13) adds hand and shield budgets, hard edges, colour de-shading and WebP
maps:

```
node lofi.mjs --hi hyper3d.glb --sheet ../../docs/art/faction-turnarounds/halden-wardens.png --out out/ \
  --flags Regularize,Prune --sliver 8 --tpu 360 --crease 50 --viewpow 6 --smooth 3 --webp 1 --aosize 512 \
  --split body:590,shield:100,hand:50 --deshade 1 --aogamma 0.5 --highlights 0.9
cp out/warden-lofi.glb ../../src/devtools/assets/warden-lofi-clean.glb
```
