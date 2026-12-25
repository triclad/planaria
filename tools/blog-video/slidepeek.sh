#!/bin/bash
# slidepeek.sh <lesson>…: each explainer slide as it looks at its end, on one sheet per lesson
export DISPLAY=:78; cd "$(dirname "$(readlink -f "$0")")"; mkdir -p peek
for i in "$@"; do (
T=$(node -e "import('./$i.mjs').then(m=>{const t=JSON.parse(require('fs').readFileSync('slides/$i.json'));console.log((m.default.slides||[]).map(s=>(t.times[s.b[1]].end-.25).toFixed(2)).join(','))})")
rm -f peek/$i-*.jpg; $PLANARIA_APP/node_modules/electron/dist/electron --no-sandbox --user-data-dir=/tmp/sp-$i slides.cjs $i 0 1 $T >/tmp/sp-$i.log 2>&1
python3 - "$i" <<'P'
import sys,glob
from PIL import Image
f=sorted(glob.glob(f'peek/{sys.argv[1]}-*.jpg')); W=960; s=Image.new('RGB',(W*2,540*((len(f)+1)//2)),'white')
for k,x in enumerate(f): s.paste(Image.open(x).resize((W,540)),(k%2*W,k//2*540))
s.save(f'/tmp/sl-{sys.argv[1]}.png'); print(sys.argv[1],len(f))
P
) & done; wait
