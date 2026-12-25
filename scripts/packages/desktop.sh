#!/usr/bin/env bash
# A small Linux desktop on a computer without a screen: a window manager, a session bus and an unlocked keychain.
#   scripts/packages/desktop.sh <command> [arguments]
export PLANARIA_PASSWORD_STORE=gnome-libsecret
# On a person's computer the session bus is the one at this address, and programs such as the GitHub CLI find it there
# without being told. Use it when there is one, so that everything meets the same keychain.
bus=/run/user/$(id -u)/bus
if [ -S "$bus" ]; then export DBUS_SESSION_BUS_ADDRESS="unix:path=$bus"; session=(); else session=(dbus-run-session --); fi
exec xvfb-run -a -s '-screen 0 1360x900x24' "${session[@]}" bash -c '
  pkill -u "$(id -u)" gnome-keyring-d 2> /dev/null; sleep 0.5
  printf "\n" | gnome-keyring-daemon --replace --unlock --components=secrets > /dev/null
  openbox > /dev/null 2>&1 & sleep 1; "$@"; code=$?; kill %1 2> /dev/null; exit $code' desktop "$@"
