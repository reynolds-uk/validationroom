# Security

## Reporting a problem

Please don't open a public issue for a security problem in ValidationRoom.

Use GitHub's private reporting instead: go to the repository's **Security** tab and choose **Report a vulnerability**. Only the maintainers can see the report.

We'll reply within five working days, say whether we can reproduce it, and agree a date for a fix and for disclosure. If you'd like credit in the release notes, say so in the report.

## What's in scope

- The CLI, the MCP server, the GitHub Action and the plugins in this repository.
- The receipt format, signing and verification.
- The website and the public receipt log at validationroom.com.

Problems in apps that ValidationRoom tests belong to those apps' owners, not to this project.

## What ValidationRoom does and doesn't do

ValidationRoom only runs its tests against apps on your own machine or in your own CI, and refuses any Supabase or app address that isn't local. The one exception is the encryption check (`tls` rules and `validationroom pqc`): it makes ordinary TLS handshakes, the same a browser makes, with the public addresses the contract names or you type. Plugins run with the same permissions as the CLI, so only install plugins you trust. The threat model is in [docs/threat-model.md](docs/threat-model.md).

## How this repository is checked

Every push runs ValidationRoom on this repository against [validationroom.yaml](validationroom.yaml), and the signed result from `main` is published to the public log. Separately, and without any model involved, CodeQL scans the code, OSV-Scanner checks the dependencies against known vulnerabilities, Gitleaks looks through the git history for committed secrets, and OpenSSF Scorecard scores how the project is run. The workflows are in [.github/workflows](.github/workflows).
