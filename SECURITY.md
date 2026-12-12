# Security

## Reporting a problem

Please don't open a public issue for a security problem in ValidationRoom.

Report a vulnerability privately through GitHub: https://github.com/reynolds-uk/validationroom/security/advisories/new (the repository's Security tab, then "Report a vulnerability"). Only the maintainers can see the report.

We'll reply within five working days and say whether we can reproduce it. We aim to release a fix within 30 days of confirming a problem, and agree the disclosure date with you; we publish a GitHub security advisory once the fix is out. If you'd like credit in the advisory and release notes, say so in the report.

## Supported versions

Fixes go into the latest release on npm. The project is a developer preview, so older versions don't get backported fixes: update to the latest with `npx validationroom@latest`.

## What's in scope

- The CLI, the MCP server, the GitHub Action and the plugins in this repository.
- The receipt format, signing and verification.
- The website and the public receipt log at validationroom.com.

Problems in apps that ValidationRoom tests belong to those apps' owners, not to this project.

## What ValidationRoom does and doesn't do

ValidationRoom only runs its tests against apps on your own machine or in your own CI, and refuses any Supabase or app address that isn't local. The one exception is the encryption check (`tls` rules and `validationroom pqc`): it makes ordinary TLS handshakes, the same a browser makes, with the public addresses the contract names or you type. Plugins run with the same permissions as the CLI, so only install plugins you trust. The threat model is in [docs/threat-model.md](docs/threat-model.md).

## How this repository is checked

Every push runs ValidationRoom on this repository against [validationroom.yaml](validationroom.yaml), and the signed result from `main` is published to the public log. Separately, and without any model involved, CodeQL scans the code, OSV-Scanner checks the dependencies against known vulnerabilities, Gitleaks looks through the git history for committed secrets, and OpenSSF Scorecard scores how the project is run. The workflows are in [.github/workflows](.github/workflows).

## Checking what you install

From 0.8.2, every package on npm is published by this repository's release workflow and carries npm's provenance: `npm audit signatures` in a project that uses ValidationRoom checks it. Each [GitHub release](https://github.com/reynolds-uk/validationroom/releases) has the same package files, a `SHA256SUMS` file (`sha256sum -c SHA256SUMS`), and a Sigstore-signed SLSA provenance statement, `validationroom-vX.Y.Z.intoto.jsonl`, whose signature is recorded in Sigstore's public transparency log.

The [assurance case](docs/assurance-case.md) sets out why we think ValidationRoom meets its security requirements, with the evidence for each claim.

