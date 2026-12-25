#!/usr/bin/env bash
# Try a Planaria browser lane by hand on a Mac, without the app. Run it from the repository root.
#   scripts/browser-lane-try.sh <lane-name>
# Starts (or reuses) a Chrome with its own data folder for this lane, prints its debugging address, writes an
# MCP config for Claude Code and prints the commands that bind Claude Code and Codex to exactly this Chrome.
# Sign in to the sites you want in the window that opens; the sign-in stays in this lane's folder only.
# Files: ~/Planaria/<lane-name>/ is the product folder (store-assets/, builds/, downloads/<date>/). Downloads
# from this Chrome go there without a save dialog, and uploads come only from there (planaria_files).
set -euo pipefail
name="${1:?usage: $0 <lane-name>}"
chrome="${PLANARIA_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
root="$HOME/Library/Application Support/Planaria/browser-lanes/$name"
dir="$root/chrome-data"
product="$HOME/Planaria/$name"
mkdir -p "$dir" "$product/store-assets/screenshots" "$product/builds" "$product/downloads"
chmod 700 "$dir"
repo="$(cd "$(dirname "$0")/.." && pwd)"
files_server="$repo/src/main/browser/files-server-main.ts"

write_download_prefs() { # Chrome's own download folder for this lane, no "ask where to save"
  mkdir -p "$dir/Default"
  node -e '
    const fs = require("fs"); const [file, dl] = process.argv.slice(1)
    let p = {}; try { p = JSON.parse(fs.readFileSync(file, "utf8")) } catch {}
    p.download = { ...(p.download || {}), default_directory: dl, prompt_for_download: false, directory_upgrade: true }
    p.savefile = { ...(p.savefile || {}), default_directory: dl }
    fs.writeFileSync(file, JSON.stringify(p))' "$dir/Default/Preferences" "$product/downloads"
}

port_ok() { # the browser at the file's port has the file's websocket path
  [ -f "$dir/DevToolsActivePort" ] || return 1
  local port ws
  port="$(sed -n 1p "$dir/DevToolsActivePort")"
  ws="$(sed -n 2p "$dir/DevToolsActivePort")"
  curl -s -m 2 "http://127.0.0.1:$port/json/version" | grep -q "$ws"
}

if port_ok; then
  echo "Reusing this lane's Chrome."
else
  rm -f "$dir/DevToolsActivePort"
  write_download_prefs
  # shellcheck disable=SC2086 # PLANARIA_CHROME_ARGS is a list of extra flags
  "$chrome" --user-data-dir="$dir" --remote-debugging-port=0 --no-first-run --no-default-browser-check ${PLANARIA_CHROME_ARGS:-} >/dev/null 2>&1 &
  for _ in $(seq 1 100); do port_ok && break; sleep 0.15; done
  port_ok || { echo "Chrome did not report a port. Close any Chrome window using $dir and run again." >&2; exit 1; }
fi

port="$(sed -n 1p "$dir/DevToolsActivePort")"
url="http://127.0.0.1:$port"
cfg="$root/claude-mcp.json"
cat >"$cfg" <<JSON
{ "mcpServers": {
  "planaria_browser": { "command": "npx", "args": ["-y", "chrome-devtools-mcp@1.16.0", "--browserUrl", "$url", "--usageStatistics=false", "--no-performance-crux", "--fileNavigations=false"] },
  "planaria_files": { "command": "npx", "args": ["-y", "tsx", "$files_server", "--browser-url", "$url", "--files-root", "$HOME/Planaria", "--product", "$name"] }
} }
JSON

echo "Lane '$name': Chrome at $url (data folder: $dir)"
echo
echo "Claude Code bound to this Chrome only:"
printf '  claude --mcp-config %q --strict-mcp-config --disallowedTools mcp__planaria_browser__upload_file\n' "$cfg"
echo
echo "Codex bound to this Chrome:"
printf "  codex -c 'mcp_servers.planaria_browser.command=\"npx\"' -c 'mcp_servers.planaria_browser.args=[\"-y\",\"chrome-devtools-mcp@1.16.0\",\"--browserUrl\",\"%s\",\"--usageStatistics=false\",\"--no-performance-crux\",\"--fileNavigations=false\"]' -c 'mcp_servers.planaria_browser.disabled_tools=[\"upload_file\"]' -c 'mcp_servers.planaria_files.command=\"npx\"' -c 'mcp_servers.planaria_files.args=[\"-y\",\"tsx\",\"%s\",\"--browser-url\",\"%s\",\"--files-root\",\"%s\",\"--product\",\"%s\"]'\n" "$url" "$files_server" "$url" "$HOME/Planaria" "$name"
echo
echo "First message to either: open <site URL> and tell me which account is signed in there, then stop."
echo "Files: put screenshots in $product/store-assets/screenshots/, then ask: click the site's upload button and attach the store-screenshots with planaria_files."
