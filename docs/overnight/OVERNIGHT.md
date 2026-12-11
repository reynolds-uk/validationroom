# Overnight build runbook

You are working unattended. Nobody will answer questions until morning. A shell loop restarts you with a fresh session after every work unit, so **this file and `docs/overnight/PROGRESS.md` are your only memory.** Read both completely at the start of every session.

Sessions rotate between different free models when one runs out, so the previous session may have been a different model that stopped mid-unit. **Never trust a commit titled `wip: autosave…`.** Treat it as unchecked work: run the checks, keep what's sound, fix or discard the rest.

## Each session, do exactly this

1. Read `SPEC.md`, `AGENTS.md`, this file and `docs/overnight/PROGRESS.md`.
2. Run `git status` and `git log --oneline -5`. You must be on branch `build`. If there are uncommitted changes from a crashed session, review them: keep what's sound, discard the rest, and commit.
3. Take the **first unit in PROGRESS.md that isn't ticked or BLOCKED**, provided everything it depends on is ticked. If its dependencies are blocked, take the next unit whose dependencies are met.
4. Re-read the SPEC sections and the issue file (`docs/issues/…`) for that unit.
5. Write a short plan (3–8 lines) under the unit in PROGRESS.md. Commit it.
6. Implement in small steps. Commit after each working step with a clear message.
7. Run the checks: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, plus any unit-specific checks listed below. Everything must pass.
8. Do the **self-review** (below). Fix everything it finds, then run the checks again.
9. Update PROGRESS.md: tick the unit, and write what was done, the evidence (the commands run and their results), any decisions you made and any loose ends.
10. Commit, run `git push origin build`, then **end the session**. Don't start a second unit in the same session.

## Self-review (every unit)

Re-read your diff (`git diff origin/build~N` or the unit's commits) against this list:
- Does it do everything the issue's "Do" and "Acceptance" sections ask, and nothing from later milestones?
- Does it break any SPEC §3 principle or AGENTS.md non-negotiable? (Models never set outcomes. Loopback only. Synthetic data only. No secrets. No "secure", "safe" or "certified" wording.)
- Are there tests for the new behaviour, including at least one failure case?
- Is there dead code, a duplicate, a TODO without an owner, or a hard-coded path?
- Do the types come from `spec/` schemas rather than being hand-copied?
- Is the writing plain (AGENTS.md writing style)?
- Would a reviewer understand the change from the commit messages alone?

## Hard rules

- Work only on branch `build`. **Never push to `main`. Never merge pull requests. Never force-push.**
- Never run `npm publish`, never deploy to Vercel, and never create, change or connect to hosted Supabase projects or any cloud service. Everything runs locally.
- Never use `sudo`. Never delete anything outside this repository. Don't install global tools. Project dependencies via pnpm are fine.
- Never weaken a test, delete a test, or edit a fixture's `expected.json` to make a failing result pass. If you believe an expectation is wrong, write the reason in PROGRESS.md under "Questions for morning" and mark the unit BLOCKED.
- No API keys exist tonight. Anything that calls a model must work against a **mock provider** in tests. Real calls stay behind environment variables and are skipped when the keys are absent.
- Docker must be running for local Supabase. If `supabase start` fails, mark the dependent units BLOCKED with the error, then continue with units that don't need it.
- **Stuck rule:** if the same check fails after 3 genuine fix attempts, stop. Write the exact error, what you tried and your best guess under the unit, mark it `BLOCKED`, commit, push and end the session.
- Don't ask questions. If something is ambiguous, choose the simplest option consistent with SPEC §3, and log it under "Decisions" in PROGRESS.md.

## Units

| ID | Unit | Depends on | Extra checks |
|---|---|---|---|
| U1 | **M1 review fixes:** (a) every `expected.json` must expect `not_reproduced` for `receipts-bucket`, except storage-open/flawed (`proven_fail`), and no fixture may expect `not_tested`; (b) fixture API routes accept the session from the cookie **or** an `Authorization: Bearer <access_token>` header (the flawed route stays unauthenticated); (c) root `packageManager` pinned to the lockfile's pnpm version, with CI using it; (d) delete `*.tsbuildinfo`, gitignore them, keep only one generate-types script | none | schema tests pass |
| U2 | **M2:** discover, seed, teardown and the loopback guard (`docs/issues/M2-…`) | U1 | on each of the 8 fixtures: discover → seed → teardown leaves row counts unchanged |
| U3 | **M3 part 1:** the plugin runner, the 4 probe plugins, the judge, and the `verify --contract` CLI (no AI) | U2 | unit tests per plugin |
| U4 | **M3 gate:** a `fixtures` script plus CI job that runs all 8 variants and compares results with `expected.json`. Iterate until 100% of flaws are `proven_fail` and there are 0 false failures | U3 | `pnpm fixtures` is green locally |
| U5 | **W1 website** per `docs/design/website-brief.md` (home, docs, spec, plugins, sample receipt page). Add `apps/web/vercel.json` limiting deployments to main. Don't deploy. | U1 | `pnpm --filter web build` passes; pages render; check at 375px |
| U6 | **M5:** receipt building, DSSE/in-toto, the `check` command, staleness and 30-day expiry, and the GitHub Action. Sigstore signing only runs in GitHub Actions, so test locally with a test signer behind an interface. | U4 | `check` tests for valid, stale and expired |
| U7 | **M4:** `packages/ai` with the AI SDK + Gateway wrapper and a mock provider; `init` (rules, merge, questions); hypotheses; explain; independence detection; cost log | U4 | a test proving model output can't change a judge outcome; mock-provider tests |
| U8 | **M6:** the receipt log in `apps/web` API routes, with local Supabase migrations for the append-only hash-chained table, `/api/verify`, `/api/registry`, `/api/stats` and the `/r/[id]` view wired to the API. Local only. | U5, U6 | hash-chain tamper test; forged-receipt rejection test |
| U9 | **M7:** MCP server (stdio). Test it with the MCP client SDK in-process: init → questions surfaced → verify → report | U7 | MCP integration test |
| U10 | **M8:** the `vr/splinter` advisory plugin (check splinter's licence first; if it's incompatible, implement 5 equivalent lints yourself), the plugin SDK guide, an example plugin in `examples/plugin-hello`, the threat model (including the CMA s.3A posture), the receipt format doc and `docs/launch.md`. **Don't publish.** | U6, U9 | example plugin runs end to end |
| U11 | **Quality pass 1:** check SPEC §13 criteria one by one. List each as met, not met or not testable tonight in PROGRESS.md. Fix the not-met items that can be fixed. | U4–U10 | all checks green |
| U12 | **Quality pass 2:** fresh-eyes review of the whole repo: consistency, duplication, error messages, README/docs accuracy, writing style, test gaps. Fix. | U11 | all checks green |
| U13 | **Quality pass 3:** run a full clean build from scratch (`git clean -xfd -e opencode.json && pnpm i && …` plus `pnpm fixtures`). Fix anything flaky. Update the README "Status" section honestly. | U12 | all green twice in a row |
| U14 | **Wrap-up:** write the morning summary at the top of PROGRESS.md (what's done, what's blocked, decisions, questions). Open or update a draft pull request from `build` to `main` with `gh pr create --draft` (or `gh pr edit`) using that summary. Set the PROGRESS.md status line to `STATUS: ALL DONE`. | all others ticked or BLOCKED | none |
