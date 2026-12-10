#!/usr/bin/env bash
# Runs opencode repeatedly, one work unit per session, until PROGRESS.md says ALL DONE.
# Usage: bash docs/overnight/overnight.sh   (from the repo root)
set -u
cd "$(git rev-parse --show-toplevel)"
LOG="$HOME/validationroom-overnight.log"
MAX_RUNS="${MAX_RUNS:-60}"
MODEL="${MODEL:-$(opencode models 2>/dev/null | grep -i deepseek | grep -i flash | head -1)}"
MODEL_FLAG=(); [ -n "$MODEL" ] && MODEL_FLAG=(-m "$MODEL")
echo "$(date) starting; model=${MODEL:-default}" | tee -a "$LOG"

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

# Get onto the build branch, carrying over any M1 work.
git add -A && git commit -qm "wip: save local work before overnight run" || true
git fetch -q origin
if git show-ref -q --verify refs/remotes/origin/build; then
  git checkout -q build && git pull -q --no-edit origin build
else
  git checkout -q -B build m1 2>/dev/null || git checkout -q -B build
  git merge -q --no-edit origin/m1 2>/dev/null || true
fi
git merge -q --no-edit origin/main || { echo "merge conflict with main, stopping" | tee -a "$LOG"; exit 1; }
git push -q -u origin build

# Local Supabase needs Docker.
docker info >/dev/null 2>&1 || echo "WARNING: Docker isn't running; Supabase units will be marked BLOCKED" | tee -a "$LOG"

stuck=0
for i in $(seq 1 "$MAX_RUNS"); do
  grep -q '^STATUS: ALL DONE' docs/overnight/PROGRESS.md && { echo "$(date) ALL DONE" | tee -a "$LOG"; break; }
  before=$(git rev-parse HEAD)
  echo "=== $(date) run $i ===" | tee -a "$LOG"
  caffeinate -i opencode run "${MODEL_FLAG[@]}" "Read docs/overnight/OVERNIGHT.md and follow it exactly. Do one work unit, push, then stop." 2>&1 | tee -a "$LOG"
  # Safety net: save and push anything left uncommitted.
  if [ -n "$(git status --porcelain)" ]; then git add -A && git commit -qm "wip: autosave after run $i"; fi
  git push -q origin build 2>>"$LOG" || true
  if [ "$(git rev-parse HEAD)" = "$before" ]; then stuck=$((stuck+1)); else stuck=0; fi
  if [ "$stuck" -ge 3 ]; then echo "$(date) no progress in 3 runs, stopping" | tee -a "$LOG"; break; fi
  sleep 20
done
echo "$(date) finished" | tee -a "$LOG"
