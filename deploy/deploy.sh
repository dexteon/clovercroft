#!/bin/bash
# Build locally, then ship dist + stack files to DexStudio and (re)start the stack.
# Run from the repo root in Git Bash: bash deploy/deploy.sh
# The tunnel credentials live only on DexStudio in ~/ai/stacks/clovercroft/cloudflared/.
set -euo pipefail
HOST=dexstudio
DEST='~/ai/stacks/clovercroft'

npm run build
tar -czf /tmp/clovercroft-dist.tgz -C dist .
ssh "$HOST" "mkdir -p $DEST/cloudflared $DEST/dist $DEST/save-api"
scp -q deploy/docker-compose.yml deploy/nginx.conf "$HOST:$DEST/"
scp -q deploy/save-api/server.py deploy/save-api/Dockerfile "$HOST:$DEST/save-api/"
scp -q /tmp/clovercroft-dist.tgz "$HOST:$DEST/dist.tgz"
ssh "$HOST" "set -e; export PATH=\"\$PATH:/usr/local/bin:/opt/homebrew/bin:\$HOME/.orbstack/bin\"; cd $DEST; rm -rf dist.new; mkdir dist.new; tar -xzf dist.tgz -C dist.new; rm -rf dist.old; mv dist dist.old; mv dist.new dist; docker compose up -d --build; docker compose restart site; docker compose ps --format '{{.Service}} {{.State}}'"
