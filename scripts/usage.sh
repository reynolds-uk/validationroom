#!/usr/bin/env bash
# What is known about use of ValidationRoom. The tool sends nothing home, so
# this reads the public places where use shows up. Needs gh (signed in as an
# owner, for the traffic numbers) and curl. Run: pnpm usage
set -uo pipefail
REPO="reynolds-uk/validationroom"
SITE="https://www.validationroom.com"

say() { printf '\n%s\n' "$1"; }

say "npm downloads of validationroom"
for period in last-day last-week last-month; do
  count=$(curl -fsS "https://api.npmjs.org/downloads/point/${period}/validationroom" | sed -n 's/.*"downloads":\([0-9]*\).*/\1/p')
  printf '  %-11s %s\n' "$period" "${count:-could not be read}"
done
echo "  Each new version is fetched a few hundred times by mirrors and scanners,"
echo "  so a jump on a release day is not people. Look at quiet days."

say "GitHub"
gh api "repos/${REPO}" --jq '"  stars \(.stargazers_count) · forks \(.forks_count) · watchers \(.subscribers_count)"' || echo "  could not be read"
gh api "repos/${REPO}/traffic/views" --jq '"  page views, 14 days: \(.count) from \(.uniques) people"' || echo "  traffic needs an owner's sign-in"
gh api "repos/${REPO}/traffic/clones" --jq '"  clones, 14 days: \(.count) from \(.uniques) sources (CI and bots included)"' || true
echo "  Where visitors came from:"
gh api "repos/${REPO}/traffic/popular/referrers" --jq '.[] | "    \(.referrer): \(.uniques) people"' || true

say "First-run reports and other issues from outside"
gh api "repos/${REPO}/issues?state=all&labels=first-run&per_page=100" --jq '"  first-run reports: \(length)"' || true
gh api "repos/${REPO}/issues?state=open&per_page=100" --jq '[.[] | select(.pull_request == null)] | "  open issues: \(length)"' || true

say "Repos that use the GitHub Action or mention the tool (public code search)"
gh api -X GET search/code -f q='validationroom filename:validationroom.yaml -user:reynolds-uk' --jq '"  contracts in other people'"'"'s public repos: \(.total_count)"' || echo "  could not be read"

say "Public log (signed receipts published from CI)"
curl -fsS "${SITE}/api/stats" | sed 's/[{}]//g; s/,/\n/g' | sed 's/^/  /' || echo "  could not be read"
echo
echo "  distinct_repos includes this repo and its example, so take those off."
