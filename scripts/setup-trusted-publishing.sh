#!/usr/bin/env bash
# One-off, run by the package owner on their own machine: tells npm that the
# release workflow in this repository may publish every ValidationRoom
# package. After this, and the NPM_TRUSTED_PUBLISHING variable, pushing a
# version tag publishes from GitHub Actions with provenance, and nobody
# publishes from a laptop again.
#
# Needs npm 11.15.0 or later, and you signed in to npm (npm login) with
# two-factor authentication on. npm asks you to confirm in the browser once;
# choose the option to skip two-factor checks for the next five minutes so the
# rest go through.
set -euo pipefail

cd "$(dirname "$0")/.."
REPO="reynolds-uk/validationroom"
WORKFLOW="release.yml"

need="11.15.0"
have="$(npm --version)"
if ! node -e 'const p=v=>v.split(".").map(Number);const [a,b]=[p(process.argv[1]),p(process.argv[2])];for(let i=0;i<3;i++){if(a[i]!==b[i])process.exit(a[i]>b[i]?0:1)}process.exit(0)' "$have" "$need"; then
  echo "This needs npm $need or later; you have $have."
  echo "Update it with: npm install -g npm@latest"
  exit 1
fi

echo "Signed in to npm as: $(npm whoami)"

packages=()
for file in packages/*/package.json plugins/*/package.json; do
  name="$(node -e 'const j=require("./"+process.argv[1]);if(!j.private)console.log(j.name)' "$file")"
  [ -n "$name" ] && packages+=("$name")
done
echo "Packages: ${#packages[@]}"

for name in "${packages[@]}"; do
  if npm trust list "$name" 2>/dev/null | grep -q "$WORKFLOW"; then
    echo "  $name: already trusts $REPO/$WORKFLOW"
    continue
  fi
  echo "  $name: adding $REPO/$WORKFLOW"
  npm trust github "$name" --file "$WORKFLOW" --repo "$REPO" --allow-publish --yes
  sleep 2
done

echo
echo "Done. Now turn on publishing from the release workflow:"
echo "  gh variable set NPM_TRUSTED_PUBLISHING -R $REPO -b true"
