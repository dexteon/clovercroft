#!/bin/bash
# One Clovercroft autopilot cycle. Schedule this (Task Scheduler, or a Hermes cron job that runs it);
# never run two at once.
#
# Roles: the model only designs. It edits level files in a history-free copy of main and has no
# shell. This script does everything else: it copies the allowed files back, runs the checks,
# hands the failures to the model for another round, commits, gates, merges and (opt-in) deploys.
# The gate is copied from main before the model starts, so nothing on the branch can weaken it.
#
# Engines (AUTOPILOT_ENGINE):
#   free    (default) free LiteLLM groups through the free-llm-workers skill's worker.py, which runs
#           an isolated headless Claude Code (no settings, hooks, MCP or global instructions)
#   claude  headless Claude Code on the Claude plan, same isolation flags
# AUTOPILOT_MODELS     comma list, one per round, last one repeats
#                      (default free: nemotron-ultra-550b,deep-synth,nemotron-ultra-550b,deep-synth)
# AUTOPILOT_ROUNDS     design and check rounds per cycle (default 4)
# AUTOPILOT_AGENT_CMD  replace the model with a shell command run inside the copy (dry runs)
# AUTOPILOT_TRIAL      set = stop after the gate and keep the branch unmerged
# Switches:
#   ~/.clovercroft-autodeploy   present = deploy after a merge (at most once per 20 hours). Off by default.
#   .autopilot-stop             present in the repo root = every run skips. Delete it to resume.
# The body is wrapped in functions so bash parses it all before running: edits to this file during
# a run cannot change the run.
main() {
  set -uo pipefail
  local REPO=/d/DexProjects/clovercroft ST=.autopilot MAX_FAILS=3
  local ENGINE=${AUTOPILOT_ENGINE:-free} ROUNDS=${AUTOPILOT_ROUNDS:-4}
  local WORKER=${FREE_LLM_WORKER:-"$(cygpath -m "$HOME" 2>/dev/null || echo "$HOME")/.claude/skills/free-llm-workers/scripts/worker.py"}
  local SCRATCH=/g/Scratch/clover-autopilot
  local MODELS
  if [ "$ENGINE" = claude ]; then MODELS=${AUTOPILOT_MODELS:-sonnet}
  else MODELS=${AUTOPILOT_MODELS:-nemotron-ultra-550b,deep-synth,nemotron-ultra-550b,deep-synth}; fi
  cd "$REPO" || exit 1
  mkdir -p "$ST"

  [ -f .autopilot-stop ] && { log "skip: .autopilot-stop present"; return 0; }
  # A lock older than 5 hours belongs to a run that crashed.
  if [ -d "$ST/lock" ] && [ -n "$(find "$ST/lock" -maxdepth 0 -mmin +300)" ]; then
    rmdir "$ST/lock" && log "reclaimed a stale lock"
  fi
  mkdir "$ST/lock" 2>/dev/null || { log "skip: another run holds $ST/lock"; return 0; }
  trap "rmdir '$REPO/$ST/lock' 2>/dev/null" EXIT

  local CUR
  CUR=$(git rev-parse --abbrev-ref HEAD)
  if [[ "$CUR" == autopilot/* ]] && [ -z "$(git status --porcelain)" ]; then
    git switch -q main && log "recovered: repo was left on $CUR"
    CUR=main
  fi
  [ "$CUR" = main ] || { log "skip: repo is on $CUR (someone is working)"; return 0; }
  [ -z "$(git status --porcelain)" ] || { log "skip: main has uncommitted changes"; return 0; }

  # Freeze the judge: copies of the gate from main, outside the repo.
  local JUDGE
  JUDGE=$(mktemp -d)
  git show main:scripts/gate.sh >"$JUDGE/gate.sh" && git show main:scripts/gate_scan.py >"$JUDGE/gate_scan.py" \
    && git show main:scripts/clue_review.py >"$JUDGE/clue_review.py" \
    || { log "could not copy the gate from main"; return 1; }

  local BR TAG
  BR="autopilot/$(date +%Y%m%d-%H%M%S)"
  TAG=${BR#autopilot/}
  git switch -q -c "$BR" || { log "could not create $BR"; return 1; }
  log "start $BR engine=$ENGINE models=$MODELS"

  # The model's workspace: a copy of main with no .git (no author names or emails), scanned for
  # identity terms before any of it leaves the machine.
  local WORK="$SCRATCH/work" OUT="$SCRATCH/out-$TAG"
  rm -rf "$WORK"
  mkdir -p "$WORK" "$OUT"
  git archive main | tar -x -C "$WORK"
  if ! python -X utf8 "$JUDGE/gate_scan.py" --tree "$WORK" >>"$ST/runs.log" 2>&1; then
    git switch -q main; halt "identity term in the repo copy; nothing was sent"; return 1
  fi
  cp docs/AUTONOMOUS_LOOP.md "$OUT/prompt.md"
  local FB="$WORK/AUTOPILOT_FEEDBACK.md"
  printf '# Checker feedback\n\nRound 1: no checks have run yet. Design your levels.\n' >"$FB"

  local r M PASSED=0
  for r in $(seq 1 "$ROUNDS"); do
    M=$(echo "$MODELS" | cut -d, -f"$r"); [ -n "$M" ] || M=$(echo "$MODELS" | tr ',' '\n' | tail -1)
    log "round $r: model $M"
    run_agent "$r" "$M"
    sync_back
    if check_round "$r"; then PASSED=1; log "round $r: checks pass"; break; fi
    log "round $r: checks failed, feedback written"
  done

  git add src/levels docs/autopilot 2>/dev/null
  if git diff --cached --quiet; then
    log "the model changed nothing usable"
  else
    git commit -q -m "autopilot: levels from $BR" >/dev/null
  fi
  [ -n "$(git status --porcelain)" ] && { git stash push -q -u -m "autopilot leftovers $BR"; log "stashed leftovers"; }

  if [ "$PASSED" = 1 ] && GATE_BASE=main bash "$JUDGE/gate.sh" >>"$ST/runs.log" 2>&1; then
    git switch -q main
    if [ -n "${AUTOPILOT_TRIAL:-}" ]; then
      log "trial run: gate passed, $BR kept unmerged for review"; rm -rf "$JUDGE"; return 0
    fi
    git merge -q --no-ff -m "autopilot: merge $BR" "$BR" || { git merge --abort; halt "merge of $BR failed"; return 1; }
    CLOVER_SNAPSHOT=write npx vitest run src/levels/__tests__/campaign.test.ts >/dev/null 2>&1
    git add src/levels/__tests__/shipped.json
    git commit -q -m "autopilot: freeze levels from $BR" >/dev/null 2>&1 || true
    echo 0 >"$ST/fails"
    log "merged $BR into main"
    if [ -f "$HOME/.clovercroft-autodeploy" ]; then
      if [ -z "$(find "$ST/last-ship" -mmin -1200 2>/dev/null)" ]; then
        if bash scripts/ship.sh >>"$ST/runs.log" 2>&1; then
          touch "$ST/last-ship"; log "deployed"
        else
          halt "deploy or live smoke check failed; ship.sh rolled the site back. See $ST/runs.log"
        fi
      else
        log "deploy skipped: last deploy under 20 hours ago"
      fi
    fi
  else
    git switch -q main
    local N
    N=$(( $(cat "$ST/fails" 2>/dev/null || echo 0) + 1 ))
    echo "$N" >"$ST/fails"
    log "cycle failed for $BR ($N in a row); branch kept for review"
    [ "$N" -ge "$MAX_FAILS" ] && halt "$N failed cycles in a row"
  fi
  rm -rf "$JUDGE"
  return 0
}

log() { echo "$(date '+%F %T') $*" | tee -a "$REPO/$ST/runs.log"; }
halt() { echo "$(date '+%F %T') $*" >"$REPO/.autopilot-stop"; log "STOPPED: $*"; }

# One design round. The model sees the prompt plus AUTOPILOT_FEEDBACK.md in its workspace.
run_agent() {
  local r=$1 M=$2
  if [ -n "${AUTOPILOT_AGENT_CMD:-}" ]; then
    (cd "$WORK" && timeout 60m bash -c "$AUTOPILOT_AGENT_CMD") >"$OUT/r$r.out" 2>&1
  elif [ "$ENGINE" = claude ]; then
    (cd "$WORK" && timeout 60m claude -p "$(cat "$OUT/prompt.md")" --model "$M" --max-turns 150 \
      --restricted --strict-mcp-config --mcp-config '{"mcpServers":{}}' --no-session-persistence \
      --tools 'Read,Edit,Write,Glob,Grep' \
      --allowedTools 'Read,Glob,Grep,Edit(./src/levels/**),Edit(./docs/autopilot/**)') >"$OUT/r$r.out" 2>&1
  else
    python -I -X utf8 "$WORKER" run -m "$M" --cwd "$WORK" --prompt-file "$OUT/prompt.md" --out "$OUT" \
      --name "r$r" --tools Read,Grep,Glob,Edit,Write --max-turns 150 >>"$REPO/$ST/runs.log" 2>&1 || return 0
    python -I -X utf8 "$WORKER" wait "$OUT" --timeout 3600 >>"$REPO/$ST/runs.log" 2>&1
    # A worker still running after the wait is stopped by the PID worker.py recorded, nothing else.
    local pid
    pid=$(python -I -c "import json,sys;print(json.load(open(sys.argv[1]))['pid'])" "$OUT/r$r.worker.json" 2>/dev/null)
    if [ -n "$pid" ] && tasklist //FI "PID eq $pid" //NH 2>/dev/null | grep -q "$pid"; then
      taskkill //PID "$pid" //T //F >/dev/null 2>&1; log "round $r: stopped worker pid $pid after the time limit"
    fi
    mv "$OUT/r$r.worker.json" "$OUT/r$r.worker.done.json" 2>/dev/null
    # Surface model or gateway errors (a 404 means the group is not reachable on this route).
    python -I -c "import json,sys;d=json.load(open(sys.argv[1]));print('round worker:', 'error' if d.get('is_error') else 'ok', d.get('num_turns'), 'turns', d.get('api_error_status') or '', (d.get('result') or '')[:160] if d.get('is_error') else '')" "$OUT/r$r.json" 2>/dev/null | while read -r line; do log "$line"; done
  fi
  return 0
}

# Copy only the files the model may change from its workspace into the branch.
sync_back() {
  local f n
  for f in "$WORK"/src/levels/world*.ts; do
    n=$(basename "$f" .ts); n=${n#world}
    [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 6 ] && cp "$f" "src/levels/world$n.ts"
  done
  for f in "$WORK"/src/levels/__tests__/world*.test.ts; do
    n=$(basename "$f" .test.ts); n=${n#world}
    [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 6 ] && cp "$f" "src/levels/__tests__/world$n.test.ts"
  done
  cp "$WORK/src/levels/index.ts" src/levels/index.ts
  mkdir -p docs/autopilot
  for f in "$WORK"/docs/autopilot/*.md; do [ -f "$f" ] && cp "$f" docs/autopilot/; done
  return 0
}

# Run the fast checks on the branch; on failure write what failed into the model's feedback file.
check_round() {
  local r=$1 ok=1 tsc camp uq
  if git diff --quiet main -- src/levels && [ -z "$(git ls-files --others --exclude-standard src/levels)" ]; then
    printf '# Checker feedback after round %s\n\nNo level files changed. This cycle must add 1 to 3 new levels: start or extend world6.ts (or the newest world file) and append it in src/levels/index.ts.\n' "$r" >"$FB"
    return 1
  fi
  tsc=$(npx tsc -b --noEmit 2>&1) || ok=0
  camp=$(npx vitest run src/levels/__tests__/campaign.test.ts 2>&1) || ok=0
  uq=$(npx vitest run src/levels/__tests__/uniqueness.test.ts 2>&1) || ok=0
  if [ "$ok" = 1 ]; then
    # Claude reads the new levels (clue wording, tone, fun). A fail blocks the merge and its notes
    # become the next round's feedback. Exit 2 = the review could not run: also no merge.
    local dump="$ST/levels-r$r.json" rv rc=0
    CLOVER_DUMP="$dump" npx vitest run src/levels/__tests__/dump.test.ts >/dev/null 2>&1 || { log "round $r: level dump failed"; return 1; }
    rv=$(python -I -X utf8 "$JUDGE/clue_review.py" "$dump" "$FB" 2>&1) || rc=$?
    log "$(echo "$rv" | tr '\n' ' ')"
    [ "$rc" = 0 ] && return 0
    if [ "$rc" != 1 ]; then
      printf '# Checker feedback after round %s\n\nThe clue review could not run this round. Your levels are unchanged; review them once more against the rules, then update LOG.md.\n' "$r" >"$FB"
      return 1
    fi
    { printf '# Checker feedback after round %s\n\nThe build checks passed. A reviewer then read your clues and asked for changes. Keep the rules and the solution valid while you fix the wording or design.\n\n' "$r"; cat "$FB"; } >"$FB.tmp" && mv "$FB.tmp" "$FB"
    return 1
  fi
  {
    echo "# Checker feedback after round $r"
    echo
    echo "Your files were checked. Fix what failed below, keep what passed, then update LOG.md."
    echo
    echo "## Typecheck"
    echo '```'; echo "$tsc" | grep -E "error TS" | head -30; echo '```'
    echo "## Campaign test failures"
    echo '```'; echo "$camp" | grep -E "FAIL|AssertionError|Error:|expected" | head -60; echo '```'
    echo "## Solution counts for levels 25 and up (each must be 1 to 3, and the solver must not time out)"
    echo '```'; echo "$uq" | grep -E "^level (2[5-9]|[3-9][0-9]|1[0-9][0-9]) " | head -40
    echo "$uq" | grep -E "FAIL .*level (2[5-9]|[3-9][0-9]|1[0-9][0-9]) |AssertionError" | head -20; echo '```'
  } >"$FB"
  return 1
}

main "$@"
exit $?
