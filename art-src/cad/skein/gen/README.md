# Skein generators

These scripts wrote the Partdown sources in `art-src/cad/skein-*/` and drove the build. They are kept for the method, and use the
paths of the session that ran them (`/home/user/cad`, a 3D Builds checkout, a `cad.sh` wrapper that checks the CLI's SHA-256).

`<model>_model.py <root>` writes `<root>/project/*.part.txt`, `main.asm.txt` and `<root>/stl/rig.json`. `build_model.sh <model> <tag>`
then builds it, exports one STL per assembly part, scales the triangle targets (`TRIS=0.68`) and runs `tools/cad-import/rig-build.mjs`.
