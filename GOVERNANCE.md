# Governance

ValidationRoom was created by David Reynolds and is open source under the Apache License 2.0. It is run by GIE Capital Limited, a company registered in England and Wales (number 16746326), which holds the rights to the name, the domain, the npm packages and this repository.

## Roles

**Maintainer.** Reviews and merges changes, decides what goes into each release, publishes releases, answers bug reports and handles security reports under [SECURITY.md](SECURITY.md). The maintainer today is the GitHub account `reynolds-uk`, for GIE Capital Limited.

**Contributors.** Anyone who opens an issue or a pull request. Contributors don't need permission to propose a change; [CONTRIBUTING.md](CONTRIBUTING.md) says what a change needs before it can be merged.

**Automated contributors.** Some changes are written by AI coding agents working for the maintainer. They follow [AGENTS.md](AGENTS.md) and go through the same CI as every other change. The maintainer is responsible for what they merge.

## How decisions are made

[SPEC.md](SPEC.md) is the source of truth for what ValidationRoom does. A change that fits the spec is decided in its pull request. A change to the spec itself, and above all to the principles in section 3 (models never decide an outcome, active tests only touch the local machine, synthetic data only, no secrets in any output), needs a written reason in the pull request and is decided by the maintainer. Disagreements are discussed in the issue or pull request, in public.

Releases follow [docs/release.md](docs/release.md). Security reports are handled privately, as [SECURITY.md](SECURITY.md) describes, and disclosed once a fix is out.

## If the maintainer is unavailable

The project has one maintainer today, so it does not yet meet the "bus factor of two" that larger projects aim for. GIE Capital Limited owns the repository, the npm packages and the domain, so access can be passed on through the company. Naming a second person with admin access to GitHub and npm is on the [roadmap](ROADMAP.md). If you'd like to help maintain ValidationRoom, open an issue.
