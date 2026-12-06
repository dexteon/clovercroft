#!/bin/bash
# Deploy main to the live site, then smoke test it. On any smoke failure, put the previous dist back.
# Called by scripts/autopilot-run.sh only when ~/.clovercroft-autodeploy exists.
# Never touches the save API data volume (deploy.sh does not either).
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
URL=https://clovercroft.cyberautomations.com
HOST=dexstudio
DEST='~/ai/stacks/clovercroft'

[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || { echo "ship: not on main"; exit 1; }
npm run build >/dev/null 2>&1 || { echo "ship: build failed"; exit 1; }
python scripts/gate_scan.py HEAD || exit 1
bash deploy/deploy.sh || { echo "ship: deploy.sh failed"; exit 1; }

smoke() {
  local html js
  html=$(curl -fsS --max-time 15 "$URL/?autopilot=$(date +%s)") || return 1
  js=$(echo "$html" | grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' | head -1)
  [ -n "$js" ] || return 1
  curl -fsS --max-time 15 -o /dev/null "$URL$js" || return 1
  [ "$(curl -fsS --max-time 15 "$URL/api/health")" = '{"ok": true}' ] || return 1
}

for i in 1 2 3 4 5 6; do
  if smoke; then echo "ship: live smoke check passed"; exit 0; fi
  sleep 10
done

echo "ship: smoke check failed, rolling back to the previous dist"
ssh "$HOST" "set -e; export PATH=\"\$PATH:/usr/local/bin:/opt/homebrew/bin:\$HOME/.orbstack/bin\"; cd $DEST; test -d dist.old; rm -rf dist.bad; mv dist dist.bad; mv dist.old dist; docker compose restart site"
exit 1
