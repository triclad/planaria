#!/usr/bin/env bash
# Prepares a fresh distribution image as a person's computer (a normal user, a desktop) and runs try-linux.sh in it.
# Started by .github/workflows/packages.yml with this checkout at /work and Node.js at /node.
set -euo pipefail
if command -v apt-get > /dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q > /dev/null
  apt-get install -yq --no-install-recommends sudo xvfb xauth openbox xdotool wmctrl imagemagick dbus dbus-x11 gnome-keyring \
    libgtk-3-bin desktop-file-utils procps ca-certificates fonts-noto-cjk fuse3 > /dev/null
else
  dnf install -yq --setopt=install_weak_deps=False sudo xorg-x11-server-Xvfb xauth openbox xdotool wmctrl ImageMagick dbus-daemon dbus-x11 gnome-keyring gtk3 nss \
    alsa-lib mesa-libgbm libXScrnSaver procps-ng desktop-file-utils git which fuse3 google-noto-sans-cjk-fonts > /dev/null
fi
if command -v apt-get > /dev/null && command -v git > /dev/null; then echo 'Git is here already, so this proves nothing about it'; fi
echo 'The desktop is installed.'
useradd -m -s /bin/bash kite
echo 'kite ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/kite
mkdir -p /work/result && chown kite /work/result
cp -R /work/packages /home/kite/packages && chown -R kite /home/kite/packages
cd /work && sudo -u kite --preserve-env=CI PATH="/node/bin:$PATH" HOME=/home/kite scripts/packages/desktop.sh scripts/packages/try-linux.sh /home/kite/packages /work/result
