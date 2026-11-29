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
