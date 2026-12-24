#!/bin/bash
# build_model.sh <key> <rev tag>   : run <key>_model.py, build, export bodies, make GLB into lab assets
set -e
cd /home/user/cad/gen
key=$1; tag=$2; root=/home/user/cad/$key
python3 ${key}_model.py $root
cd $root
/home/user/cad/cad.sh project --manifest new --picture look.png 2>&1 | grep -E "^ERROR|Fault" || true
for b in $(cat bodies.txt); do /home/user/cad/cad.sh project --stl stl/$b.stl --body $b >/dev/null 2>&1 || echo FAIL $b; done
python3 /home/user/cad/gen/scale_tris.py stl/rig.json ${TRIS:-1}
node /home/user/hostfall/tools/cad-import/rig-build.mjs stl/rig.json /home/user/hostfall/src/devtools/assets/skein-$key-$tag.glb | python3 -c "import json,sys; d=json.load(sys.stdin); print('tris',d['total'],'h',round(d['height'],2))"
