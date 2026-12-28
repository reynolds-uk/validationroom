#!/usr/bin/env bash
# Kept as a record: it worked through docs/next/PLAN.md, which is no longer the plan.
# Ran opencode repeatedly, one unit of docs/next/PLAN.md per session, until no
# unit is left unticked. Rotates through free models when one runs out.
# Rotates through free models: when one hits its usage limit, it moves to the next.
# When every model is exhausted, it waits and tries again.
# Usage (from the repo root):  caffeinate -i bash scripts/agent-loop.sh
# Optional: MODELS="opencode/a opencode/b" to set the rotation yourself.
set -u
cd "$(git rev-parse --show-toplevel)"
LOG="$HOME/validationroom-overnight.log"
MAX_HOURS="${MAX_HOURS:-14}"
WAIT_WHEN_EXHAUSTED="${WAIT_WHEN_EXHAUSTED:-1800}"   # seconds to wait when every model is out
END=$(( $(date +%s) + MAX_HOURS * 3600 ))
TMP=$(mktemp)

# Build the rotation, best first. Names are matched against `opencode models`.
if [ -z "${MODELS:-}" ]; then
  ALL=$(opencode models 2>/dev/null)
  MODELS=""
  for pat in 'deepseek.*flash' 'subq|savant' 'muse|ember' 'hy4' 'mimo' 'flint'; do
    m=$(echo "$ALL" | grep -iE "$pat" | grep -i free | head -1)
    [ -n "$m" ] && MODELS="$MODELS $m"
  done
fi
set -- $MODELS
[ $# -eq 0 ] && { echo "No free models found. Run: opencode models" | tee -a "$LOG"; exit 1; }
MODEL_LIST=("$@")
N=${#MODEL_LIST[@]}
echo "$(date) starting; rotation: ${MODEL_LIST[*]}" | tee -a "$LOG"

# Unattended permissions for this repo only (local file, never committed).
if [ ! -f opencode.json ]; then
cat > opencode.json <<'JSON'
{
  "$schema": "https://opencode.ai/config.json",
  "permission": {
    "edit": "allow",
    "webfetch": "allow",
    "bash": {
      "*": "allow",
      "sudo *": "deny",
      "rm -rf /*": "deny",
      "rm -rf ~*": "deny",
      "git push origin main*": "deny",
      "git push --force*": "deny",
      "git push -f*": "deny",
      "npm publish*": "deny",
      "pnpm publish*": "deny",
      "vercel*": "deny",
      "gh pr merge*": "deny"
    }
  }
}
JSON
fi
grep -qx 'opencode.json' .git/info/exclude || echo 'opencode.json' >> .git/info/exclude

# Get onto the build branch, carrying over any local work.
git add -A && git commit -qm "wip: save local work before run" || true
git fetch -q origin
if git show-ref -q --verify refs/remotes/origin/build; then
  git checkout -q build && git pull -q --no-edit origin build
else
  git checkout -q -B build
fi
git merge -q --no-edit origin/main || { echo "merge conflict with main, stopping" | tee -a "$LOG"; exit 1; }
git push -q -u origin build

docker info >/dev/null 2>&1 || echo "WARNING: Docker isn't running; Supabase units may be BLOCKED" | tee -a "$LOG"

idx=0          # current model
out=0          # models exhausted in this cycle
stuck=0        # runs that produced no commit (excluding limit errors)
run=0
while [ "$(date +%s)" -lt "$END" ]; do
  grep -q '^## .*\[ \]' docs/next/PLAN.md || { echo "$(date) ALL DONE" | tee -a "$LOG"; break; }
  run=$((run+1))
  model=${MODEL_LIST[$idx]}
  before=$(git rev-parse HEAD)
  echo "=== $(date) run $run, model $model ===" | tee -a "$LOG"
  opencode run -m "$model" "Read AGENTS.md and docs/next/PLAN.md. Build the first unit marked [ ] and nothing else, with tests. Push to main, wait for CI to pass (fix it if not), tick the unit in PLAN.md, push again, then stop." 2>&1 | tee "$TMP" | tee -a "$LOG"

  # Safety net: save and push anything left uncommitted.
  if [ -n "$(git status --porcelain)" ]; then git add -A && git commit -qm "wip: autosave after run $run ($model)"; fi
  git push -q origin build 2>>"$LOG" || true

  if grep -qiE 'usage limit|rate limit|quota|too many requests|model (is )?(not available|unavailable)|insufficient' "$TMP" && [ "$(git rev-parse HEAD)" = "$before" ]; then
    echo "$(date) $model is out; switching" | tee -a "$LOG"
    out=$((out+1)); idx=$(( (idx+1) % N ))
    if [ "$out" -ge "$N" ]; then
      echo "$(date) every model is out; waiting $WAIT_WHEN_EXHAUSTED s" | tee -a "$LOG"
      sleep "$WAIT_WHEN_EXHAUSTED"; out=0
    else
      sleep 5
    fi
    continue
  fi
  out=0

  if [ "$(git rev-parse HEAD)" = "$before" ]; then
    stuck=$((stuck+1))
    echo "$(date) no commit from $model ($stuck in a row); trying the next model" | tee -a "$LOG"
    idx=$(( (idx+1) % N ))
    [ "$stuck" -ge $(( N + 2 )) ] && { echo "$(date) no progress from any model, stopping" | tee -a "$LOG"; break; }
  else
    stuck=0
  fi
  sleep 15
done
rm -f "$TMP"
echo "$(date) finished" | tee -a "$LOG"
