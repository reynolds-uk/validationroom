# Overnight progress

STATUS: IN PROGRESS

## Morning summary
(written in U14)

## Units
- [x] U1 M1 review fixes
- [ ] U2 M2 discover/seed/teardown (in progress this session)
- [ ] U3 M3 plugins + judge
- [ ] U4 M3 gate (fixtures 100% / 0)
- [ ] U5 W1 website
- [ ] U6 M5 receipts, check, action
- [ ] U7 M4 multi-vendor AI (mock provider)
- [ ] U8 M6 log, verify, registry, stats
- [ ] U9 M7 MCP server
- [ ] U10 M8 advisory plugin, SDK docs, threat model
- [ ] U11 Quality pass 1 (SPEC §13)
- [ ] U12 Quality pass 2 (fresh eyes)
- [ ] U13 Quality pass 3 (clean build)
- [ ] U14 Wrap-up and draft PR

## Unit notes
(plans, evidence, loose ends, written per unit)

### U1 M1 review fixes
Plan:
- Check the four review points against the tree; commit 4e4b88b already covers most of them.
- Fix `fixtures/README.md`, which still lists `not_tested` for `receipts-bucket` and says the flawed route uses the service-role key.
- Add a fixture test that enforces the expected outcomes (receipts-bucket rule, no `not_tested`, valid states, contract/rules match).
- Delete leftover `*.tsbuildinfo`, confirm one generate-types script and the pinned pnpm version in CI.
- Run typecheck, lint, test and build; tick the unit with evidence.

Done:
- (a) All 8 `expected.json` files already had `receipts-bucket: not_reproduced`, except `storage-open/flawed` (`proven_fail`), and none expected `not_tested`. Commit 4e4b88b fixed the JSON; `fixtures/README.md` still said otherwise, so the summary table and the note under it now match.
- (b) Both base API routes already accept a session from the cookie or an `Authorization: Bearer <token>` header (via `supabaseForRequest`). The `route-unauth` flawed override has no `authorization` or `getUser` call (`grep -c` returned 0) and uses the anon key, so it stays unauthenticated. The README no longer claims it uses the service-role key.
- (c) Root `packageManager` is `pnpm@12.28.0`; `node_modules/.modules.yaml` and the lockfile's `packageManagerDependencies` both say 12.28.0. CI uses `pnpm/action-setup@v4` with no `version`, which reads `packageManager`.
- (d) No `*.tsbuildinfo` is tracked (`git ls-files | grep tsbuildinfo` gives none), `.gitignore` has `*.tsbuildinfo`, and `packages/core/scripts/generate-types.ts` is the only generate-types script.
- Added `fixtures/expected.test.ts` (6 tests) so the expected outcomes are checked rather than just described. It asserts the 8 twins, the five allowed outcomes, no `not_tested`, one outcome per contract rule, the `receipts-bucket` rule above, and `proven_fail` only on seeded flaws. Wired into Vitest via `fixtures/**/*.test.ts`.

Evidence:
- `pnpm typecheck` — all workspaces pass.
- `pnpm lint` — clean.
- `pnpm test` — 2 files, 18 tests pass (12 schema, 6 fixture).
- `pnpm build` — all packages and `apps/web` `next build` succeed.
- Node check over the 8 `expected.json` files printed `not_reproduced` for every `receipts-bucket` except `storage-open/flawed` (`proven_fail`), and `no` for `not_tested` in every file.
- `pnpm exec prettier --check` clean for the new test and README.

Loose ends:
- The M1 acceptance mentions `pnpm --filter fixtures/expenses dev VARIANT=<name>`, but `fixtures/expenses` has no `package.json`; the README documents a manual `psql` plus `pnpm dev` route instead. U2 builds seeding and teardown, so it can add the scripted runner.
- Builds recreate `*.tsbuildinfo` on disk; they stay untracked and ignored.

### U2 M2 discover/seed/teardown
Plan:
- Add a loopback guard (`assertLoopbackUrl`) and call it from every entry point that takes a Supabase, database or app URL; unit-test accepts and refusals.
- Add discovery: introspect public tables, columns, primary keys, foreign keys, RLS and policies; list storage buckets and object policies; read auth settings; parse Next App Router route handlers into paths and methods. Assemble `AppModel` deterministically.
- Add seeding: create `vr_a`, `vr_b`, `vr_admin` through the local admin API, insert marker rows into each contract table in foreign-key order, upload a marker object per storage rule. Return exactly what was created.
- Add teardown: delete recorded objects, rows and personas in reverse order, tolerate repeats, and expose a helper that always runs it when the work throws.
- Add `ProbeContext`: per-persona REST and storage wrappers plus a scoped HTTP client for the app host. Keys stay inside closures.
- Add a gated integration test that resets each of the 8 fixture variants, runs discover → seed → teardown and checks row counts, plus twin `app-model` comparisons.
- Run typecheck, lint, test, the integration test and build; tick with evidence.

## Decisions
(choices made where the spec was silent)

## Questions for morning
