#!/usr/bin/env bash
# Runs ValidationRoom on real apps from public GitHub repos, the way a new user
# would: clone, `validationroom start` (local Supabase built from the repo's own
# migrations), `init --no-ai`, `verify`. Everything runs against local Supabase on this machine, with test
# users and test rows the run creates and deletes. Nothing contacts the apps'
# live sites or projects.
#
# These are other people's apps, and some may be live. So this prints what we
# need to improve ValidationRoom (did each stage work, how many rules were
# drafted, why a rule couldn't be tested) and never which app's rules failed:
# failures are only counted across all the apps together, the reports and
# receipts stay on the runner, and the CLI's own output isn't printed.
#
# Usage: scripts/try-real-apps.sh owner/repo [owner/repo ...]
set -uo pipefail

CLI="${CLI:-$PWD/packages/cli/dist/cli.js}"
MIGRATIONS_JS="$(dirname "$CLI")/migrations.js"
WORK="${RUNNER_TEMP:-/tmp}/real-apps"
RESULTS="$WORK/results.jsonl"
rm -rf "$WORK" && mkdir -p "$WORK"
: > "$RESULTS"

record() { # label stage [field=value ...] -> one JSON line
  node -e '
    const [label, stage, ...pairs] = process.argv.slice(1);
    const row = { label, stage };
    for (const pair of pairs) { const i = pair.indexOf("="); row[pair.slice(0, i)] = pair.slice(i + 1); }
    console.log(JSON.stringify(row));
  ' "$@" >> "$RESULTS"
}

last_error() { # the error lines of a log (or its last lines), without colour codes
  local clean
  clean=$(sed -e 's/\x1b\[[0-9;]*m//g' "$1" | grep -v '^\s*$')
  { echo "$clean" | grep -E 'ERROR|error|Applying migration' | tail -n 4
    echo "$clean" | tail -n 1; } | awk '!seen[$0]++' | tr '\n' ' ' | cut -c1-600
}

i=0
for repo in "$@"; do
  i=$((i + 1))
  label="app-$i"
  dir="$WORK/$label"
  echo "::group::$label ($repo)"

  if ! timeout 120 git clone -q --depth 1 "https://github.com/$repo" "$dir" 2>"$WORK/$label-clone.log"; then
    record "$label" clone "repo=$repo" "error=$(last_error "$WORK/$label-clone.log")"
    echo "::endgroup::"; continue
  fi
  cd "$dir" || continue
  migrations=$(ls supabase/migrations/*.sql 2>/dev/null | wc -l | tr -d ' ')
  framework=$(node -e '
    const p = JSON.parse(require("fs").readFileSync("package.json", "utf-8"));
    const d = { ...p.dependencies, ...p.devDependencies };
    console.log(d["@tanstack/react-start"] ? "tanstack-start" : d.next ? "next" : d.vite ? "vite" : "other");
  ' 2>/dev/null || echo unknown)

  # Two things in a repo stop `supabase start` that have nothing to do with the
  # app: version files cached from the hosted project (supabase/.temp), which
  # can name images that aren't public, and a .env file the Supabase CLI can't
  # parse. ValidationRoom reads keys from `supabase status`, so neither is needed.
  rm -rf supabase/.temp
  for env in .env .env.local; do [ -f "$env" ] && mv "$env" "$env.vr-moved"; done

  # What ValidationRoom would tell the person, before and after supabase start.
  found=$(node --input-type=module -e "
    const { migrationProblems } = await import(process.argv[1]);
    console.log(migrationProblems(process.cwd()).map((p) => p.problem).join(' | '));
  " "$MIGRATIONS_JS" 2>/dev/null)

  if ! timeout 900 node "$CLI" start > "$WORK/$label-start.log" 2>&1; then
    record "$label" start "repo=$repo" "framework=$framework" "migrations=$migrations" \
      "error=$(last_error "$WORK/$label-start.log")" "found=$found"
    supabase stop --no-backup > /dev/null 2>&1
    cd "$WORK"; echo "::endgroup::"; continue
  fi
  # How the local copy was built: counts only.
  copy=$(node -e '
    const fs = require("fs");
    try {
      const c = JSON.parse(fs.readFileSync(".validationroom/local-copy.json", "utf-8"));
      const n = (o) => c.steps.filter((s) => s.outcome === o).length;
      console.log(`${c.clean}/${c.migrations} clean; data ${n("skipped_data")}, exists ${n("skipped_exists")}, ` +
        `not allowed ${n("skipped_not_allowed")}, superseded ${n("skipped_superseded")}, late ${n("applied_late")}, ` +
        `not applied ${n("not_applied")}; tables that may differ ${c.tablesThatMayDiffer.length}`);
    } catch { console.log("all clean"); }
  ' 2>/dev/null)
  # The commonest reasons statements never applied (error first lines, no values).
  copy_errors=$(node -e '
    const fs = require("fs");
    try {
      const c = JSON.parse(fs.readFileSync(".validationroom/local-copy.json", "utf-8"));
      const counts = {};
      for (const s of c.steps.filter((s) => s.outcome === "not_applied")) {
        const key = (s.error || s.code || "unknown").replace(/"[^"]*"/g, "\"…\"");
        counts[key] = (counts[key] || 0) + 1;
      }
      const first = {};
      for (const s of c.steps.filter((s) => s.outcome === "not_applied")) {
        const key = (s.error || s.code || "unknown").replace(/"[^"]*"/g, "\"…\"");
        first[key] = first[key] || s.error;
      }
      console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([k, n]) => `${n}× ${first[k]}`).join(" | "));
    } catch { console.log(""); }
  ' 2>/dev/null)

  if ! timeout 300 node "$CLI" init --no-ai --app-name "$label" > "$WORK/$label-init.log" 2>&1; then
    record "$label" init "repo=$repo" "framework=$framework" "migrations=$migrations" \
      "copy=$copy" "copyErrors=$copy_errors" "error=$(last_error "$WORK/$label-init.log")"
    supabase stop --no-backup > /dev/null 2>&1
    cd "$WORK"; echo "::endgroup::"; continue
  fi

  timeout 600 node "$CLI" verify --out "$WORK/$label-out" > "$WORK/$label-verify.log" 2>&1
  code=$?
  if [ "$code" -ge 2 ] || [ ! -f "$WORK/$label-out/receipt.json" ]; then
    record "$label" verify "repo=$repo" "framework=$framework" "migrations=$migrations" \
      "copy=$copy" "copyErrors=$copy_errors" "error=$(last_error "$WORK/$label-verify.log")"
  else
    # Only what was drafted and what couldn't be tested is kept per app.
    node -e '
      const fs = require("fs");
      const [label, repo, framework, migrations, receiptPath, contractPath, out, copy, copyErrors] = process.argv.slice(1);
      const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf-8"));
      const rules = (fs.readFileSync(contractPath, "utf-8").match(/^  - id: /gm) || []).length;
      const notTested = receipt.results.filter((r) => r.outcome === "not_tested");
      const tested = receipt.results.filter((r) => r.outcome === "proven_fail" || r.outcome === "not_reproduced");
      fs.appendFileSync(out, JSON.stringify({
        label, stage: "done", repo, framework, migrations, copy, copyErrors, rules,
        not_tested: notTested.length,
        reasons: notTested.map((r) => `${r.rule}: ${(r.reason || r.detail || "").slice(0, 300)}`),
        // Kept only for the totals below, never printed per app.
        _failed: tested.filter((r) => r.outcome === "proven_fail").length,
        _held: tested.filter((r) => r.outcome === "not_reproduced").length,
        // The kind of rule that failed, from its id, for the totals only.
        _failedKinds: tested.filter((r) => r.outcome === "proven_fail").map((r) =>
          /-not-public$/.test(r.rule) ? "private" : /-protected-columns$/.test(r.rule) ? "protected_columns" :
          /-bucket-private$/.test(r.rule) ? "storage_private" : /-owner-only$/.test(r.rule) ? "isolation" : /-team-only$/.test(r.rule) ? "team_isolation" :
          r.rule === "no-secret-keys-in-browser" ? "client_secrets" : r.rule === "webhooks-check-signatures" ? "webhook_signature" :
          r.rule === "debug-routes-need-sign-in" ? "debug_routes" : "other"),
        // What the test user managed to do first, for the totals only.
        _failedHow: tested.filter((r) => r.outcome === "proven_fail").map((r) => (/ (read|added|changed|deleted|moved) /.exec(r.detail || "") || [])[1] || "other"),
        teams: receipt.results.filter((r) => /-team-only$/.test(r.rule)).length,
      }) + "\n");
    ' "$label" "$repo" "$framework" "$migrations" "$WORK/$label-out/receipt.json" validationroom.yaml "$RESULTS" "$copy" "$copy_errors"
  fi

  supabase stop --no-backup > /dev/null 2>&1
  cd "$WORK"
  echo "::endgroup::"
done

node -e '
  const rows = require("fs").readFileSync(process.argv[1], "utf-8").trim().split("\n").filter(Boolean).map(JSON.parse);
  const done = rows.filter((r) => r.stage === "done");
  const lines = [];
  lines.push(`## ValidationRoom on ${rows.length} real apps`, "");
  lines.push("| App | Repo | Framework | Migrations | Local copy | Got to | Rules drafted | Not tested |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const r of rows) {
    lines.push(`| ${r.label} | ${r.repo} | ${r.framework ?? ""} | ${r.migrations ?? ""} | ${r.copy ?? ""} | ${r.stage} | ${r.rules ?? ""} | ${r.not_tested ?? ""} |`);
  }
  const sum = (key) => done.reduce((n, r) => n + (r[key] || 0), 0);
  lines.push("", `Finished: ${done.length} of ${rows.length}. Across those apps together: ${sum("rules")} rules, ${sum("_held")} held, ${sum("_failed")} failed, ${sum("not_tested")} not tested.`);
  const kinds = {};
  for (const kind of done.flatMap((r) => r._failedKinds || [])) kinds[kind] = (kinds[kind] || 0) + 1;
  if (Object.keys(kinds).length > 0) {
    lines.push("", "Failed rules by kind, across all the apps: " + Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(", ") + ".");
  }
  const how = {};
  for (const did of done.flatMap((r) => r._failedHow || [])) how[did] = (how[did] || 0) + 1;
  if (Object.keys(how).length > 0) {
    lines.push("", "What got through first, across all the apps: " + Object.entries(how).map(([k, n]) => `${k} ${n}`).join(", ") + ".");
  }
  lines.push("", `Rules about teams: ${sum("teams")}, in ${done.filter((r) => r.teams > 0).length} apps.`);
  const stopped = rows.filter((r) => r.stage !== "done");
  if (stopped.length > 0) {
    lines.push("", "### Where runs stopped", "");
    for (const r of stopped) {
      lines.push(`- ${r.label}, at ${r.stage}: ${r.error}`);
      if (r.found) lines.push(`  - doctor would have said: ${r.found}`);
    }
  }
  const rebuilt = rows.filter((r) => r.copyErrors);
  if (rebuilt.length > 0) {
    lines.push("", "### Statements the local copy could not apply, commonest first", "");
    for (const r of rebuilt) lines.push(`- ${r.label}: ${r.copyErrors}`);
  }
  const reasons = done.flatMap((r) => r.reasons.map((reason) => `${r.label} ${reason}`));
  if (reasons.length > 0) {
    lines.push("", "### Why rules could not be tested", "");
    for (const reason of reasons) lines.push(`- ${reason}`);
  }
  const text = lines.join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) require("fs").appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
' "$RESULTS"
