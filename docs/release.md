# Releasing a new version

Releases are published to npm from the owner's machine. CI must be green on
`main` first.

## 1. Bump the version

Every package in `packages/` and `plugins/` shares one version. Change it in
each `package.json`, in `server.json` and in `apps/web/lib/site.ts` (for example `0.4.0` to
`0.4.1`); tests fail if any of them differ. The site's homepage, structured data and `/llms.txt`
take the version from `site.ts`. If the minor version changed, also change it in the README
status line and the docs page. Commit and push, and wait for CI.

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

## 3. Tag the release and move the action's tag

```bash
git tag v0.7.1 && git push origin v0.7.1
git tag -f v0 && git push -f origin v0
```

The first line (with the new version) runs `.github/workflows/release.yml`. It
builds and tests that commit, packs every package, signs one SLSA provenance
statement over all the tarballs with Sigstore keyless from the workflow's
GitHub identity, and attaches the tarballs, the signed statement and
SHA256SUMS to a GitHub release. Anyone can check a package came from this
repository's workflow at that tag.

The second line moves `v0`, which people use the GitHub Action by
(`reynolds-uk/validationroom/action@v0`), to the release commit. The release
workflow only runs for full version tags, so moving `v0` releases nothing.

Run these only after step 2 worked: each line runs whether or not the one
before it did, so a failed publish would still move `v0`.

## 4. Update the MCP Registry entry

`server.json` lists ValidationRoom in the official MCP Registry. A test keeps
its version equal to the CLI's, so it changes with step 1. After npm has the
new version:

```bash
mcp-publisher login github && mcp-publisher publish
```

Run the two together, and only once `npm view validationroom version` shows the
new version. The registry's login expires within minutes, so a login followed
by a wait for npm ends in "Invalid or expired Registry JWT token"; logging in
again fixes it.

Install `mcp-publisher` once with `brew install mcp-publisher`.

## 5. Check it

```bash
cd ~
npx validationroom@latest --version
npx validationroom@latest pqc vercel.com
```

## Later: publish to npm from CI

The release workflow can also publish to npm, with npm's provenance and no
npm token or login. It needs each of the ten packages set up on npmjs.com
(package settings, trusted publisher: GitHub Actions, repository
`reynolds-uk/validationroom`, workflow `release.yml`), then the repository
variable `NPM_TRUSTED_PUBLISHING` set to `true`. After that, step 2 is no
longer needed: step 3's tag publishes.
