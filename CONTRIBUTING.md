# Contributing

Thanks for helping. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md), and [GOVERNANCE.md](GOVERNANCE.md) says who decides what. Bugs and ideas go in [GitHub issues](https://github.com/reynolds-uk/validationroom/issues). Security problems don't: see [SECURITY.md](SECURITY.md).

## Changes

Setting up takes a few minutes: install Node.js 22 or later, pnpm and Docker, then run `pnpm install` and `pnpm test`. `pnpm fixtures` also needs the Supabase CLI. [docs/architecture.md](docs/architecture.md) explains how the code is laid out.

Open a pull request against `main`. Before you do:

- Read [SPEC.md](SPEC.md), which the code follows, and [AGENTS.md](AGENTS.md), which sets the project's rules (they apply to people too).
- Add or change tests for what you change. A new check needs a fixture app with the flaw and a fixed twin under `fixtures/`.
- Code that guards what ValidationRoom may touch (the local-only check, the app data check, the prompt guard) has property tests with fast-check (`*.property.test.ts`) that try thousands of generated inputs. Add one when you change that code.
- Run `pnpm i --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm test && pnpm build`. CI runs the same, plus the fixture apps against a real local Supabase, CodeQL, OSV-Scanner and Gitleaks. `pnpm coverage` runs the unit tests with coverage of the shipped code. CI also runs every test, including the fixture apps and the CLI end to end, against a local Supabase with coverage (`pnpm coverage:full`), and fails if statement coverage drops below 89% or branch coverage below 79%, so new code needs tests that exercise it.
- Keep the README, the docs page and SPEC.md in step with the change, in the same pull request.

## Coding standards

TypeScript in strict mode and ESM, formatted with Prettier (`pnpm format`) and checked with the ESLint configuration in this repository. `pnpm typecheck` and `pnpm lint` enforce the rules, and CI fails on any error. Prose in docs and the interface follows the writing rules in [AGENTS.md](AGENTS.md): plain British English, short sentences, no overclaiming.

## Sign-off

Please sign off your commits (`git commit -s`), which adds a `Signed-off-by` line. It certifies, under the [Developer Certificate of Origin](https://developercertificate.org/), that you wrote the change or otherwise have the right to submit it under the project's licence.

## Dependencies

Don't add an npm dependency without asking first in an issue: the lockfile is frozen and every dependency is something users have to trust.

By contributing you agree that your work is licensed under the [Apache License 2.0](LICENSE).
