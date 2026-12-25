#!/usr/bin/env bash
# Installs the .deb the way its owner does, opens it from the list of apps, uses it, installs over it and removes it;
# then opens the AppImage. For throwaway computers only, inside a desktop session (see .github/workflows/packages.yml):
#   scripts/packages/try-linux.sh <folder with the packages> <folder for results> [--full]
set -uo pipefail
packages=$(realpath "$1"); mkdir -p "$2"; out=$(realpath "$2"); full=${3:-}
deb=$(ls "$packages"/*.deb); image=$(ls "$packages"/*.AppImage); failed=0
say() { echo "$*" | tee -a "$out/package.txt"; }
check() { local name=$1; shift; local note; if note=$("$@" 2>"$out/error.txt"); then say "PASS  $name${note:+ · $note}"; else say "FAIL  $name · $(tail -3 "$out/error.txt" | tr '\n' ' ')"; failed=1; fi; }
shot() { import -window root "$out/$1.png" 2>/dev/null || true; }
die() { echo "$*" >&2; return 1; }
# The main process says it. Planaria's own window always runs with --no-sandbox (sandbox: false in src/main/index.ts), on a Mac too.
sandboxed() { local main; main=$(ps -eo args | grep -E '^[^ ]*/planaria( |$)' | grep -v -- --type=); [ -n "$main" ] && ! grep -q -- --no-sandbox <<< "$main"; }
window() { for _ in $(seq 120); do xdotool search --onlyvisible --name '^Planaria$' 2>/dev/null | head -1 | grep . && return; sleep 0.5; done; die 'No window opened'; }

. /etc/os-release; say "$PRETTY_NAME · $(uname -m) · kernel $(uname -r) · user $(id -un)"
say "User namespaces limited by AppArmor: $(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 'no such setting')"
for f in "$deb" "$image"; do say "$(basename "$f") · $(du -m "$f" | cut -f1) MB · SHA-256 $(sha256sum "$f" | cut -d' ' -f1)"; done

install_deb() { sudo apt-get install -y "$deb" > "$out/apt.txt" 2>&1 || { tail -5 "$out/apt.txt" >&2; return 1; }; dpkg-query -W -f '${Version} ${Status}' planaria; command -v git > /dev/null || { die 'Git did not come along'; return 1; }; ! ldd /opt/Planaria/planaria | grep 'not found' >&2; }
listed() { desktop-file-validate /usr/share/applications/planaria.desktop && grep -m1 '^Exec=' /usr/share/applications/planaria.desktop; }
from_menu() {
  (gtk-launch planaria > "$out/app.txt" 2>&1 &); window > /dev/null || { tail -5 "$out/app.txt" >&2; return 1; }
  sleep 6; shot after-install
  sandboxed || { die "Chromium's sandbox is off"; return 1; }; echo "Chromium's sandbox is on"
}
close_app() { wmctrl -c Planaria; for _ in $(seq 40); do pgrep -f /opt/Planaria/planaria > /dev/null || return 0; sleep 0.5; done; pkill -f /opt/Planaria/planaria; die 'The app did not end with its window'; }
again() { echo mine > "$HOME/.config/Planaria/kept.txt"; sudo apt-get install -y --reinstall "$deb" > /dev/null 2>&1 && test -f "$HOME/.config/Planaria/kept.txt"; }
removed() { sudo apt-get remove -y planaria > /dev/null 2>&1; [ ! -e /opt/Planaria ] && [ ! -e /usr/share/applications/planaria.desktop ] || { die 'Files stay behind'; return 1; }; test -f "$HOME/.config/Planaria/kept.txt"; }
open_image() {
  chmod +x "$image"; ("$image" > "$out/appimage.txt" 2>&1 &); window > /dev/null || { tail -5 "$out/appimage.txt" >&2; return 1; }
  sleep 6; shot appimage
  if sandboxed; then echo "Chromium's sandbox is on"; else echo "WITHOUT Chromium's sandbox on this system"; fi
  wmctrl -c Planaria; sleep 3; pkill -f '[p]lanaria --' ; true
}

export PLANARIA_KEEP_SANDBOX=1
if ! command -v apt-get > /dev/null; then
  check 'Open the AppImage without installing anything' open_image
  node scripts/installed-walk.mjs "$out/installed" "$image" || failed=1
  exit $failed
fi
check 'Install the .deb with its dependencies' install_deb
check 'It is in the list of apps' listed
check 'Open it from the list of apps' from_menu
check 'The window closes and nothing stays behind' close_app
accounts=(); command -v gh > /dev/null && accounts=(--accounts)
node scripts/installed-walk.mjs "$out/installed" /opt/Planaria/planaria "${accounts[@]}" || failed=1
if [ "$full" = --full ]; then
  node scripts/walkthrough.mjs "$out/walkthrough" /opt/Planaria/planaria || failed=1
  node scripts/infrastructure-walk.mjs "$out/infrastructure" zh-CN /opt/Planaria/planaria || failed=1
fi
check 'Install over the installed app: the data is kept' again
check 'Remove it: the program is gone, the data stays' removed
check 'Open the AppImage without installing anything' open_image
exit $failed
