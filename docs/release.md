# Releasing a new version

Releases are published to npm from the owner's machine. CI must be green on
`main` first.

## 1. Bump the version

Every package in `packages/` and `plugins/` shares one version. Change it in
each `package.json` (for example `0.3.0` to `0.3.1`), and the version named on
the homepage's "Where it is" section, the README status line and the docs page
if the minor version changed. Commit and push, and wait for CI.

## 2. Publish

```bash
cd ~/Code/validationroom
git pull
pnpm install
pnpm build
pnpm -r publish --access public
```

npm asks you to confirm in the browser, or with the QR code, for the first
package; the rest follow. It sends one "Successfully published" email per
package.

npm holds new versions for a short review before they install, usually 10 to
20 minutes. `npm view validationroom version` shows when the new one is live.

## 3. Check it

```bash
cd ~
npx validationroom@latest --version
npx validationroom@latest pqc vercel.com
```

## Later: release from CI

`.github/workflows/release.yml` publishes on a version tag with npm's trusted
publishing, so no npm token or login is needed. It needs each of the ten
packages set up on npmjs.com (package settings, trusted publisher: GitHub
Actions, repository `reynolds-uk/validationroom`, workflow `release.yml`).
After that a release is `git tag v0.3.1 && git push --tags`.
