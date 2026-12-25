#!/bin/bash
# full decode, length of picture vs sound, loudness, contact sheet across the film
cd "$(dirname "$(readlink -f "$0")")"; for i in "$@"; do f=video/$i.mp4
err=$(ffmpeg -v error -i $f -f null - 2>&1 | head -3)
v=$(ffprobe -v error -select_streams v -show_entries stream=duration -of csv=p=0 $f); a=$(ffprobe -v error -select_streams a -show_entries stream=duration -of csv=p=0 $f)
vol=$(ffmpeg -hide_banner -i $f -af volumedetect -vn -f null - 2>&1 | grep -oE "(mean|max)_volume: [-0-9.]+" | tr '\n' ' ')
echo "$i v=$v a=$a $vol err=[$err] $(du -k $f | cut -f1)KB"
n=$(python3 -c "print(max(2,float('$v')/30))"); ffmpeg -y -v error -i $f -vf "fps=1/$n,scale=480:-1,tile=6x5" -frames:v 1 /tmp/sheet-$i.png; done
