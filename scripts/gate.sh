#!/bin/bash
# Clovercroft autopilot gate. Checks the current branch against main and exits 0 only when the
# branch is safe to merge. It never merges, pushes or deploys (scripts/autopilot-run.sh does that).
# The autopilot agent must not edit this file: the path allowlist below rejects any branch that does.
# Usage: bash scripts/gate.sh
set -euo pipefail
cd "${GATE_REPO:-$(git rev-parse --show-toplevel)}"
BASE=${GATE_BASE:-main}
DIST_CAP_KB=3000

fail() { echo "GATE FAIL: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }

[ -f .autopilot-stop ] && fail "stop file .autopilot-stop is present"
[ "$(git rev-parse --abbrev-ref HEAD)" != "$BASE" ] || fail "run the gate on an autopilot branch, not $BASE"
[ -z "$(git status --porcelain)" ] || fail "working tree is not clean: commit or discard first"
git merge-base --is-ancestor "$BASE" HEAD || fail "branch is not based on the tip of $BASE"
ok "branch is clean and based on $BASE"

CHANGED=$(git diff --name-only "$BASE"...HEAD)
[ -n "$CHANGED" ] || fail "no changes against $BASE"
# Only new world files (6 and up), their tests, the campaign index and the autopilot notes.
ALLOW='^(src/levels/world([6-9]|[1-9][0-9])\.ts|src/levels/__tests__/world([6-9]|[1-9][0-9])\.test\.ts|src/levels/index\.ts|docs/autopilot/[A-Za-z0-9_-]+\.md)$'
BAD=$(echo "$CHANGED" | grep -Ev "$ALLOW" || true)
[ -z "$BAD" ] || fail "files outside the autopilot allowlist:
$BAD"
GONE=$(git diff --name-status --diff-filter=DR "$BASE"...HEAD)
[ -z "$GONE" ] || fail "deleting or renaming files is not allowed:
$GONE"
ok "paths: $(echo "$CHANGED" | wc -l | tr -d ' ') files, all on the allowlist"

npx tsc -b --noEmit >/dev/null || fail "typecheck"
ok "typecheck"
npx oxlint >/dev/null 2>&1 || fail "lint errors (run npx oxlint)"
ok "lint"
mkdir -p .autopilot
npx vitest run >.autopilot/vitest.log 2>&1 || { tail -40 .autopilot/vitest.log >&2; rm -f .autopilot/vitest.log; fail "tests"; }
grep -E "Tests +[0-9]+ passed" .autopilot/vitest.log | sed 's/^/ok   /'
rm -f .autopilot/vitest.log
npm run build >/dev/null 2>&1 || fail "build"
KB=$(du -sk dist | cut -f1)
[ "$KB" -le "$DIST_CAP_KB" ] || fail "dist is ${KB} KB, cap is ${DIST_CAP_KB} KB"
ok "build (${KB} KB)"
python "$(dirname "$0")/gate_scan.py" "$BASE" || exit 1
echo "GATE PASS"
