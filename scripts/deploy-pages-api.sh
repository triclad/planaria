#!/usr/bin/env bash
# Deploy the website to the Cloudflare Pages project with one API call, no asset-upload JWT:
# builds _site, packs it into _worker.js (scripts/pages-worker.py) and POSTs a deployment whose manifest is empty.
# For environments where the Cloudflare token is injected by a proxy (growth-ops-cloud), where
# `wrangler pages deploy` / `launch deploy` fail with "Authorization failed [code: 8000013]".
#   CLOUDFLARE_ACCOUNT_ID   account that holds the project (or LAUNCH_CLOUDFLARE_ACCOUNT_ID)
#   CLOUDFLARE_API_TOKEN    optional; omit where the proxy adds the token
#   PAGES_PROJECT           default: planaria;  PAGES_BRANCH  default: main (production)
set -euo pipefail
cd "$(dirname "$0")/.."
acct="${CLOUDFLARE_ACCOUNT_ID:-${LAUNCH_CLOUDFLARE_ACCOUNT_ID:?set CLOUDFLARE_ACCOUNT_ID}}"
project="${PAGES_PROJECT:-planaria}"; branch="${PAGES_BRANCH:-main}"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
scripts/build-site.sh "$tmp/site" >/dev/null
node scripts/mac-download.mjs "$tmp/site/release.json"
python3 scripts/pages-worker.py "$tmp/site" "$tmp/w"
auth=(); [[ -n "${CLOUDFLARE_API_TOKEN:-}" ]] && auth=(-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN")
curl -sS "${auth[@]}" -X POST "https://api.cloudflare.com/client/v4/accounts/$acct/pages/projects/$project/deployments" \
  --form-string 'manifest={}' --form-string "branch=$branch" \
  --form-string "commit_hash=$(git rev-parse HEAD)" --form-string "commit_message=$(git log -1 --format=%s | head -c 200)" \
  -F "_worker.js=@$tmp/w/_worker.js;filename=_worker.js;type=application/javascript+module" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); r=d.get("result") or {}; print("success:", d.get("success"), d.get("errors") or ""); print("deployment:", r.get("id"), r.get("url"), (r.get("latest_stage") or {}).get("status")); sys.exit(0 if d.get("success") else 1)'
