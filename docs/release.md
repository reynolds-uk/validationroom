# Releasing a new version

Pushing a version tag publishes the release: `.github/workflows/release.yml` builds,
tests, signs and publishes every package to npm, makes the GitHub release, moves `v0`
and lists the version in the MCP Registry. CI must be green on `main` first.

## 1. Bump the version

Every package in `packages/` and `plugins/` shares one version. Change it in
each `package.json`, in `server.json`, in `claude-plugin/.claude-plugin/plugin.json` and
`claude-plugin/.mcp.json`, and in `apps/web/lib/site.ts` (for example `0.4.0` to
`0.4.1`); tests fail if any of them differ. The site's homepage, structured data and `/llms.txt`
take the version from `site.ts`. If the minor version changed, also change it in the README
status line and the docs page. Commit and push, and wait for CI.

The Claude Code plugin is served from the `v0` tag, so people get a new version once the
release workflow has moved it.

## 2. Tag the release

```bash
git pull
git tag v0.26.0
git push origin v0.26.0
```

The tag (with the new version) runs `.github/workflows/release.yml`. It
builds and tests that commit, packs every package, publishes them to npm with npm's
provenance, signs one SLSA provenance
statement over all the tarballs with Sigstore keyless from the workflow's
GitHub identity, and attaches the tarballs, the signed statement and
SHA256SUMS to a GitHub release. Anyone can check a package came from this
repository's workflow at that tag.

npm can take 10 to 20 minutes to serve a new version, and the workflow waits for it. Until
it has finished, `npm view validationroom version` and the Claude Code plugin still give the
version before.

When the release job has worked, the workflow moves `v0`, which people use
the GitHub Action by (`reynolds-uk/validationroom/action@v0`), to the release
commit. It only does that for the newest 0.x tag, so re-running an older
release leaves `v0` alone. If that job ever fails, move it by hand:

```bash
git fetch --tags
git tag -f v0 v0.26.0
git push -f origin v0
```

## 3. The MCP Registry entry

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
gh workflow run release.yml -f tag=v0.26.0 -f registry_only=true
```

Or list the version by hand once `npm view validationroom version` shows it:

```bash
mcp-publisher login github
mcp-publisher publish
```

Run the two together: the registry's login expires within minutes. Install
`mcp-publisher` once with `brew install mcp-publisher`.

## 4. Check it

```bash
cd ~
npx validationroom@latest --version
npx validationroom@latest pqc vercel.com
```

## How publishing to npm works

Each of the ten packages trusts `reynolds-uk/validationroom`'s `release.yml` to publish it, so
there is no npm token or login anywhere. The workflow publishes the same tarballs the signed
statement names, so npm and the GitHub release hold the same bytes, and it skips any version
already on npm, so running it again is harmless.

A new package needs that trust set up once, from the owner's machine:
`bash scripts/setup-trusted-publishing.sh`, with npm 11.15.0 or later and signed in to npm. The
repository variable `NPM_TRUSTED_PUBLISHING` turns publishing from CI on and is set to `true`.

To publish without the workflow, run `pnpm install && pnpm build && pnpm -r publish --access public`
from a clean checkout of the tag. Those packages won't carry npm's provenance.
