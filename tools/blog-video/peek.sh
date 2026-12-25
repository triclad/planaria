#!/bin/bash
# peek.sh <lesson>…: finished frames, two per filmed beat, on one sheet per lesson
cd "$(dirname "$(readlink -f "$0")")"; P=${PY:-python3}
for i in "$@"; do ( T=$($P -c "
import timing;L=timing.timeline('$i');print(','.join(f\"{b['start']+(b['end']-b['start'])*k:.1f}\" for b in L['beats'] if b['kind']=='app' for k in (.45,.9)))")
$P compose.py $i peek $T; $P - $i <<'X'
import sys,glob
from PIL import Image
f=sorted(glob.glob(f'peek/c-{sys.argv[1]}-*.jpg')); W=800; s=Image.new('RGB',(W*3,450*((len(f)+2)//3)))
for k,x in enumerate(f): s.paste(Image.open(x).resize((W,450)),(k%3*W,k//3*450))
s.save(f'/tmp/pk-{sys.argv[1]}.png'); print(sys.argv[1],len(f))
X
) & done; wait
