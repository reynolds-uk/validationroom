# Contributing

Thanks for helping. Bugs and ideas go in [GitHub issues](https://github.com/reynolds-uk/validationroom/issues). Security problems don't: see [SECURITY.md](SECURITY.md).

## Changes

Open a pull request against `main`. Before you do:

- Read [SPEC.md](SPEC.md), which the code follows, and [AGENTS.md](AGENTS.md), which sets the project's rules (they apply to people too).
- Add or change tests for what you change. A new check needs a fixture app with the flaw and a fixed twin under `fixtures/`.
- Code that guards what ValidationRoom may touch (the local-only check, the app data check, the prompt guard) has property tests with fast-check (`*.property.test.ts`) that try thousands of generated inputs. Add one when you change that code.
- Run `pnpm i --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm test && pnpm build`. CI runs the same, plus the fixture apps against a real local Supabase, CodeQL, OSV-Scanner and Gitleaks.
- Keep the README, the docs page and SPEC.md in step with the change, in the same pull request.

Don't add an npm dependency without asking first in an issue: the lockfile is frozen and every dependency is something users have to trust.

By contributing you agree that your work is licensed under the [Apache License 2.0](LICENSE).
