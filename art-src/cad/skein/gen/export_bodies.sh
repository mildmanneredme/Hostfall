#!/bin/sh
# usage: export_bodies.sh <root>/project <outdir> body...
proj=$1; out=$2; shift 2
for b in "$@"; do /home/user/cad/cad.sh "$proj" --stl "$out/$b.stl" --body "$b" >/dev/null 2>&1 || echo FAIL $b; done
