#!/bin/bash
# lane.sh <display> <lesson>…: films lessons one after another on their own screen and with their own home folder and keychain
d=$1; shift; cd "$(dirname "$(readlink -f "$0")")"; mkdir -p /tmp/home$d
for i in "$@"; do unshare -m dbus-run-session -- bash -c "mount --bind /tmp/home$d /home/me; mkdir -p /tmp/keys$d; printf '\n' | HOME=/tmp/keys$d gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1; PLANARIA_PASSWORD_STORE=gnome-libsecret DISPLAY=:$d timeout 420 node record.mjs $i" >raw/$i.log 2>&1; echo "$i $? $(grep -E 'done|FAIL' raw/$i.log | tail -1)" >>raw/lanes.log; done
