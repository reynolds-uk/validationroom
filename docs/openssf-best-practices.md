# OpenSSF Best Practices badge: answers for the form

The badge is at https://www.bestpractices.dev. Sign in with GitHub, choose
"Add project", give `https://github.com/reynolds-uk/validationroom`, and
answer the passing-level questions with these. Each answer points at the
evidence. Once it's granted, add the badge to the README and Scorecard's
CII-Best-Practices check picks it up.

## Basics

- Description and how to get it: README.md, https://validationroom.com, `npx validationroom`.
- How to contribute, and the requirements: CONTRIBUTING.md.
- Licence: Apache-2.0, in LICENSE (an OSI-approved licence).
- Documentation of what it does and how to use it: https://validationroom.com/docs, SPEC.md, docs/.
- Discussion: GitHub issues; HTTPS everywhere; English.

## Change control

- Public version control: Git on GitHub; every change has history.
- Unique version numbers: semantic versions (0.7.1), the same across all packages; tags `v0.7.1`.
- Release notes: CHANGELOG.md, and a GitHub release for each version from 0.7.1.

## Reporting

- Bug reports: GitHub issues, which are answered.
- Vulnerability reports: SECURITY.md, private reporting through GitHub security advisories (turned on), reply within five working days.

## Quality

- Working build: `pnpm build`, the same in CI (.github/workflows/ci.yml).
- Automated tests: Vitest unit tests (`pnpm test`) and twelve fixture apps run against a real local Supabase on every push (`pnpm fixtures`).
- New functionality gets tests: CONTRIBUTING.md and AGENTS.md require it; CI blocks a failing change.
- Warnings: TypeScript in strict mode and ESLint, both run in CI and fail the build.

## Security

- The developers know secure design: the threat model is docs/threat-model.md; the principles (local-only probes, synthetic data, no secrets in outputs, models never decide an outcome) are SPEC.md §3 and enforced by tests.
- Cryptography: no home-made cryptography. Receipts and releases are signed with Sigstore keyless through the sigstore library; hashes are SHA-256; the post-quantum check uses Node's OpenSSL.
- Secured delivery: npm over HTTPS; GitHub releases carry a Sigstore-signed SLSA provenance statement and SHA256SUMS.
- Known vulnerabilities fixed: OSV-Scanner on every push, Dependabot weekly; anything ignored is listed with a reason and an expiry in osv-scanner.toml.
- No leaked credentials: Gitleaks scans the history on every push; the CLI never writes keys into reports, receipts or logs (SPEC.md §3.4).

## Analysis

- Static analysis: CodeQL on every push, plus TypeScript strict and ESLint.
- Dynamic analysis: the fixture apps run the real tool against real local Supabase instances with planted flaws on every push, and ValidationRoom runs on its own site's contract (.github/workflows/validationroom.yml).
