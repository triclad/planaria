#!/bin/bash
# frames.sh <lesson>…: timing, then every explainer frame, two processes at a time
export DISPLAY=:78; cd "$(dirname "$(readlink -f "$0")")"
for i in "$@"; do ${PY:-python3} timing.py $i; rm -rf frames/$i; mkdir -p frames/$i; for p in 0 1 2; do $PLANARIA_APP/node_modules/electron/dist/electron --no-sandbox --user-data-dir=/tmp/fr-$p slides.cjs $i $p 3 2>/dev/null & done; wait
# one of the processes can die without a word; then a slide would show the wrong picture
${PY:-python3} - $i <<'E' || exit 1
import json,os,sys,math
i=sys.argv[1]; have={int(f[:6]) for f in os.listdir(f"frames/{i}")}
gone=[f for a,b in json.load(open(f"slides/{i}.json"))["slides"] for f in range(math.ceil(a*30),math.ceil(b*30)) if f%90==0 and f not in have]
if gone: sys.exit(f"{i}: frames missing from {gone[0]} to {gone[-1]}, run it again")
E
echo "$i frames $(ls frames/$i | wc -l)"; done
