#!/bin/bash
# posters.sh <lesson>=<seconds>…: the still shown before a video plays
cd "$(dirname "$(readlink -f "$0")")"; O=../../site/blog/img
for a in "$@"; do i=${a%=*}; ffmpeg -y -v error -ss ${a#*=} -i video/$i.mp4 -frames:v 1 -vf scale=1280:-2 /tmp/po-$i.png; python3 -c "
from PIL import Image; Image.open('/tmp/po-$i.png').convert('RGB').save('$O/v-$i.webp',quality=84,method=6)"; done
