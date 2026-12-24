#!/bin/bash
# loop.sh <name> <rev> : regen config, export bodies, build GLB, copy to lab assets
set -e
cd /home/user/cad/gen
bodies=$(python3 ${1}_cfg.py)
./export_bodies.sh /home/user/cad/4fb23ad0/project /home/user/cad/4fb23ad0/stl $bodies
python3 /home/user/cad/gen/scale_tris.py /home/user/cad/4fb23ad0/stl/rig.json ${TRIS:-1}
node /home/user/hostfall/tools/cad-import/rig-build.mjs /home/user/cad/4fb23ad0/stl/rig.json /home/user/hostfall/src/devtools/assets/skein-$1-$2.glb | python3 -c "import json,sys; d=json.load(sys.stdin); print('tris',d['total'],'h',round(d['height'],2))"
