# Releasing a new version

Releases are published to npm from the owner's machine. CI must be green on
`main` first.

## 1. Bump the version

Every package in `packages/` and `plugins/` shares one version. Change it in
each `package.json`, in `server.json`, in `claude-plugin/.claude-plugin/plugin.json` and
`claude-plugin/.mcp.json`, and in `apps/web/lib/site.ts` (for example `0.4.0` to
`0.4.1`); tests fail if any of them differ. The site's homepage, structured data and `/llms.txt`
take the version from `site.ts`. If the minor version changed, also change it in the README
status line and the docs page. Commit and push, and wait for CI.

The Claude Code plugin is served from the `v0` tag, so people get a new version once the
release workflow has moved it.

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

## 3. Tag the release

```bash
git pull
git tag v0.23.0
git push origin v0.23.0
```

The tag (with the new version) runs `.github/workflows/release.yml`. It
builds and tests that commit, packs every package, signs one SLSA provenance
statement over all the tarballs with Sigstore keyless from the workflow's
GitHub identity, and attaches the tarballs, the signed statement and
SHA256SUMS to a GitHub release. Anyone can check a package came from this
repository's workflow at that tag.

When the release job has worked, the workflow moves `v0`, which people use
the GitHub Action by (`reynolds-uk/validationroom/action@v0`), to the release
commit. It only does that for the newest 0.x tag, so re-running an older
release leaves `v0` alone. If that job ever fails, move it by hand:

```bash
git fetch --tags
git tag -f v0 v0.23.0
git push -f origin v0
```

## 4. The MCP Registry entry

`server.json` lists ValidationRoom in the official MCP Registry. A test keeps
its version equal to the CLI's, so it changes with step 1. The release
workflow lists the new version itself: its last job waits until npm serves
the new version (npm holds a new version for a short review, usually 10 to 20
minutes, and the registry checks npm first), then signs in to the registry as
the repository through GitHub's OIDC token and publishes. There is no login to
keep.

If that job fails, the release still stands. To run only that job again, for
a tag that's already released:

```bash
gh workflow run release.yml -f tag=v0.23.0 -f registry_only=true
```

Or list the version by hand once `npm view validationroom version` shows it:

```bash
mcp-publisher login github
mcp-publisher publish
```

Run the two together: the registry's login expires within minutes. Install
`mcp-publisher` once with `brew install mcp-publisher`.

## 5. Check it

```bash
cd ~
npx validationroom@latest --version
npx validationroom@latest pqc vercel.com
```

## Publishing to npm from CI

The release workflow can publish to npm itself, with npm's provenance and no
npm token or login anywhere. It publishes the same tarballs the signed
statement names, so npm and the GitHub release hold the same bytes, and it
skips any version already on npm, so running it again is harmless.

To turn it on, once, from your own machine:

1. Update npm if it's older than 11.15.0: `npm install -g npm@latest`.
2. `npm login` if `npm whoami` doesn't show you.
3. `bash scripts/setup-trusted-publishing.sh`. It tells npm that
   `reynolds-uk/validationroom`'s `release.yml` may publish each of the ten
   packages. npm asks you to confirm in the browser once; tick the option to
   skip two-factor checks for five minutes and the rest go through.
4. `gh variable set NPM_TRUSTED_PUBLISHING -R reynolds-uk/validationroom -b true`

From then on, step 2 above isn't needed: pushing the tag in step 3 publishes.
Check the first one on npmjs.com, where each package shows a provenance
badge. Once that works, you can set each package to require two-factor
authentication and disallow tokens (package settings, publishing access), so
the workflow is the only way to publish.
