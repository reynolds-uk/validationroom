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

## 3. Move the action's tag

People use the GitHub Action as `reynolds-uk/validationroom/action@v0`. Point
`v0` at the release commit, so they get the same version as npm:

```bash
git tag -f v0
git push -f origin v0
```

The release workflow only runs for full version tags such as `v0.4.1`, so
moving `v0` publishes nothing.

## 4. Update the MCP Registry entry

`server.json` lists ValidationRoom in the official MCP Registry. A test keeps
its version equal to the CLI's, so it changes with step 1. After npm has the
new version:

```bash
mcp-publisher login github
mcp-publisher publish
```

Install `mcp-publisher` once with `brew install mcp-publisher`.

## 5. Check it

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
After that a release is `git tag v0.4.1 && git push origin v0.4.1`, then step 3.
