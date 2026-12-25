#!/usr/bin/env bash
# Builds the website into _site/ (or $1): the static files in site/, plus what launchkit needs at the site root.
# - Search Console's verification file (written by `launch apply` next to launch.yaml)
# - _headers with X-Robots-Tag: noindex while launch.yaml says cloudflare.pages.noindex: true
# - release.json: site/release.json points the download button at the DMG (R2 bucket planaria-downloads);
#   DMG_URL / DMG_SIZE override it for a one-off build. Without it the button says the download opens soon.
# - blog videos: BLOG_VIDEO_URL (https, no trailing slash) makes the site and the blog load them from there and leaves the
#   files out of the build. Needed for scripts/deploy-pages-api.sh, whose single worker cannot carry videos.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-_site}"
rm -rf "$out"
cp -R site "$out"
cp google*.html "$out"/ 2>/dev/null || true
if grep -Eq '^[[:space:]]+noindex:[[:space:]]*true' launch.yaml; then
  printf '/*\n  X-Robots-Tag: noindex\n' > "$out/_headers"
fi
if [[ -n "${DMG_URL:-}" ]]; then
  case "$DMG_URL" in https://*) ;; *) echo "DMG_URL must be https" >&2; exit 1 ;; esac
  python3 -c 'import json,os,sys; json.dump({"url":os.environ["DMG_URL"],"size":os.environ.get("DMG_SIZE","")},sys.stdout)' > "$out/release.json"
fi
if [[ -n "${BLOG_VIDEO_URL:-}" ]]; then
  [[ "$BLOG_VIDEO_URL" =~ ^https://[A-Za-z0-9./_-]+$ ]] || { echo "BLOG_VIDEO_URL must be a plain https address" >&2; exit 1; }
  find "$out/index.html" "$out/blog" -name '*.html' -exec python3 -c 'import sys,pathlib
for f in sys.argv[2:]: p=pathlib.Path(f); p.write_text(p.read_text(encoding="utf-8").replace("\"/blog/video/","\""+sys.argv[1]+"/"),encoding="utf-8")' "$BLOG_VIDEO_URL" {} +
  rm -rf "$out/blog/video"
fi
echo "built $out: $(find "$out" -type f | wc -l | tr -d ' ') files"
