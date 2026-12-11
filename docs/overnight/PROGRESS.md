# Overnight progress

STATUS: ALL DONE

## Morning summary

All fourteen units are done. Nothing is BLOCKED. U1 to U13 were built across several overnight sessions; this session only wrote the summary, set the status and opened the draft pull request.

What is in the repo: the whole v0.1 shape from SPEC §11, all local-first. The core pipeline (discover, seed, probe, judge, teardown) with the four probe plugins and the plugin runner. The multi-vendor AI layer with a mock provider, rule merging, hypotheses, explain, caching and the cost log. DSSE/in-toto receipts with Sigstore behind an interface. The CLI (`init`, `verify`, `check`, `publish`, `mcp`), the MCP server, the GitHub Action, `vr/splinter`, `examples/plugin-hello`, the fixture suite, and the website and receipt log in `apps/web`.

Final evidence (U13, two consecutive runs): `pnpm typecheck`, `pnpm lint`, `pnpm test` (377 passed, 20 skipped), `pnpm build`, `pnpm fixtures` (8 of 8 variants) and `pnpm test:integration` (11 passed) all pass.

What could not be checked tonight:

- Real model runs with Anthropic, OpenAI or Google keys. The AI paths are tested against a mock provider.
- Sigstore signing against the real Fulcio and Rekor. There is no OIDC identity on this machine, so the DSSE and bundle code is tested with a test signer.
- The MCP acceptance transcript in a live Claude Code session.
- The GitHub Action and the daily log-head job on GitHub, and any Vercel or Supabase deployment. Nothing is deployed or published.

Decisions: each unit's section below has the detail. The main ones: no hosted Supabase project was created or changed, so the M6 table is a local migration; the rate limiter is in memory; the canonical-JSON helpers stay duplicated across packages for now; local receipts are `local-unsigned`; and a 3xx answer to anon still counts as a route bypass.

Questions: one is open, listed under Questions for morning at the end of this file. The origin remote here is the personal repo, so receipts made in this checkout name it rather than the validationroom org.

## Units

- [x] U1 M1 review fixes
- [x] U2 M2 discover/seed/teardown
- [x] U3 M3 plugins + judge
- [x] U4 M3 gate (fixtures 100% / 0)
- [x] U5 W1 website
- [x] U6 M5 receipts, check, action
- [x] U7 M4 multi-vendor AI (mock provider)
- [x] U8 M6 log, verify, registry, stats
- [x] U9 M7 MCP server
- [x] U10 M8 advisory plugin, SDK docs, threat model
- [x] U11 Quality pass 1 (SPEC §13)
- [x] U12 Quality pass 2 (fresh eyes)
- [x] U13 Quality pass 3 (clean build)
- [x] U14 Wrap-up and draft PR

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

Done:

- Added `loopback.ts`: `isLoopbackUrl` and `assertLoopbackUrl` accept `127.0.0.1`, `::1` and `localhost` over http, https, postgres and postgresql; they reject hosted Supabase and Vercel hosts, look-alike subdomains and invalid URLs. Error messages name the host and never include credentials. Wired into `discoverApp` (Supabase and database URLs), `seedApp`, `teardownApp` and `createProbeContext` (Supabase and app URLs).
- Added discovery under `packages/core/src/discover/`. It reads tables, columns, primary and foreign keys, RLS flags and policies from the Postgres catalogs; storage buckets and `storage.objects` policies; GoTrue settings plus an anon-key check against PostgREST; and Next App Router route handlers, turning `[id]` into `*`. Output is sorted and deterministic. `serialiseAppModel` writes the JSON shape the schema describes.
- Added `seed/values.ts` with pure row building and foreign-key ordering, and `seed/index.ts` with the admin API, marker rows, marker objects, recorded artefacts, idempotent teardown and `withSeededApp`. `seedApp` tears down its own partial work when it fails.
- Added `context.ts` with per-persona PostgREST and Storage clients, an anon client, and an HTTP client pinned to the app's origin (protocol-relative and absolute URLs to other hosts are refused). Keys and tokens live in closures, not properties.
- Added `pipeline.integration.test.ts` (11 tests) covering the 8 fixture variants, the flawed/fixed model comparison, cleanup after a mid-seed failure and cleanup when the work throws. Added `pnpm test:integration` at the root and a short section in `fixtures/README.md`.

Evidence:

- `pnpm typecheck` — all workspaces pass.
- `pnpm lint` — clean.
- `pnpm test` — 6 files, 55 tests pass; the 11 gated integration tests skip without `VR_INTEGRATION=1`.
- `pnpm build` — all packages and `apps/web` build.
- `pnpm test:integration` — 11 tests pass against local Supabase (587–1141 ms each). On each of the 8 variants, `profiles`, `expenses`, `storage.objects` and `auth.users` counts return exactly to their starting values, and a second teardown changes nothing.
- The same integration run validates every `app-model` against `spec/app-model.schema.json` with Ajv, round-trips `serialiseAppModel`, and checks the twin models: identical apart from policies and bucket visibility. `isolation-broken` shows a SELECT policy with `using = "true"`, `anon-read` shows a policy for the `anon` role, `storage-open` shows `public = true`, and `route-unauth` models are equal.
- `pnpm exec prettier --check` clean for the new and changed files.

Loose ends:

- Docker Desktop is installed as a cask link but the app itself is missing, so local Supabase could not start at first. `colima start` provided the Docker daemon and `supabase start` then worked. Nothing was installed globally.
- Storage policies live on `storage.objects`, not per bucket, so each discovered bucket lists the same policy set. A bucket filter in a policy is visible in its `using` text but is not evaluated during discovery.
- No `supabase/config.toml` is committed; `supabase start` used its defaults. The fixtures runner in U4 may want one.
- CI does not run `pnpm test:integration` because it has no Docker; that check is local, as the runbook's extra check expects.
- The integration test drops and recreates `public.profiles` and `public.expenses` in the local database, so it is for a throwaway instance only. This is noted in `fixtures/README.md`.

Decisions:

- Personas are fixed at `vr_a`, `vr_b` and `vr_admin`, as U2 names them. Claims come from a same-named contract persona; `vr_admin` falls back to the contract's `admin` persona, then to `{ app_role: "admin" }`. `anon` is a client with no user account.
- The loopback guard also applies to database URLs, which the issue only mentions for Supabase and app URLs. SPEC §12 says any non-loopback target is refused, so the extra check follows the spec.
- Dynamic Next segments are written as `*` in `api_routes`, matching the contract's `GET /api/expenses/*`.
- Seeding uses the service role through the admin, PostgREST and Storage APIs. The service key is never passed to `ProbeContext`; plugins receive persona sessions and the anon key only.
- A single primary key per seeded table is required to record what teardown must delete. A table without one fails with a clear error rather than guessing.

### U3 M3 plugins + judge

Plan:

- Add the plugin contract to core (`ProbePlugin`, probe cases and observations, judgements), a context wrapper that enforces each manifest's targets, evidence redaction and the runner that gives every rule one outcome.
- Add the four probe plugins as workspace packages under `plugins/` (isolation + role_access, anon/private, storage, route auth) with unit tests using fake persona and HTTP clients, including failure cases.
- Add the verify orchestration in core (discover, seed, probe, judge, teardown) that writes a report and an unsigned receipt built to `spec/receipt.schema.json`.
- Add the `validationroom verify --contract` CLI (no AI), with arguments that default to environment variables and never print keys.
- Run typecheck, lint, test and build, then a local run against one fixture variant to check the wiring; leave the full 8-variant gate to U4.

Resume note (11th December, after the run-3 autosave):

- Review the autosaved code above against the issue. Keep the structure (plugin types, permission wrapper, runner, four plugins, verify orchestration, CLI) and fix what is unsound.
- Fix: isolation probes filter the owner column by persona name instead of the target persona's user id; storage never probes anon upload; route probes pick the first seeded table instead of the table the route names.
- Fix: CLI typecheck needs the plugins to expose their source types; remove the unused import and the unused report parameter.
- Add tests: runner and permissions, redaction, receipt/report, and a unit test per plugin including a leak and a no-leak case.
- Registry: add the plugin test glob to Vitest, then run the checks and a single-variant local run.

Done:

- Reviewed the run-3 autosave and kept its structure: `ProbePlugin`, probe cases and observations, a permission wrapper, the runner, the four plugins, `verifyContract`, the report and the unsigned receipt, and the CLI. Fixed what the review found:
  - Isolation probes filtered the owner column by the persona name (`vr_b`) instead of the target persona's user id, which PostgREST rejects for a uuid. The target row and the cross-persona select now use `target.userId`.
  - Route probes took the first seeded table, so a dynamic expenses route could receive a profile id. They now prefer the table named in the route path.
  - The route plugin did not declare `supabase-rest` even though it reads a seeded id through a persona client, so every dynamic route became `not_tested`. It now declares both `app-http` and `supabase-rest`.
  - Storage now probes anon upload as well as download, list and public download.
  - The CLI failed `pnpm typecheck` because plugin packages pointed their `types` at an unbuilt `dist/`. They now expose `src/index.ts` types, like core; the stale committed-ignored `dist` folder is gone and the unused `Rule` import is removed.
  - The runner now refuses to let a judge pass a rule when any observation errored, rejects a judge outcome outside the four allowed states, checks evidence ids are from the same rule and plugin, overwrites a case id or persona the plugin reports wrongly, and separates a manifest refusal (`TargetRefusedError`) from other scope errors.
- Added 93 tests across runner, redaction, receipt/report and the four plugins, including leak and no-leak cases, errored probes, a crashed judge, a bad outcome, missing evidence, undeclared targets and service-role refusal.
- Fixed one fixture bug found by the wiring run: `isolation-broken/flawed` used `using (true)` with no role, which also opened anon reads and made `profiles-private` `proven_fail` against an expectation of `not_reproduced`. The override now says `to authenticated`, which matches its comment and keeps the seeded isolation flaw. No `expected.json` was changed.

Evidence:

- `pnpm typecheck` — all workspaces pass, including `packages/cli`.
- `pnpm lint` — clean.
- `pnpm test` — 13 files, 148 tests pass (up from 55); the 11 gated integration tests skip without `VR_INTEGRATION=1`.
- `pnpm build` — all packages, plugins and `apps/web` build.
- `pnpm test:integration` — 11 tests pass; one run timed out at the 5 s default on `route-unauth/flawed`, passed alone in 536 ms and passed in a full rerun.
- Manual wiring run against the live local Supabase (temporary script, deleted): for `isolation-broken`, `anon-read` and `storage-open`, both twins, `verifyContract` returned every non-route rule exactly as `expected.json` says, including the flawed rule as `proven_fail` and the fixed twin as `not_reproduced`. `api-requires-login` was `not_tested` because no Next server was running; the route probes came back as `fetch failed`, which is the honest reading. The full 8-variant gate stays for U4.
- `pnpm exec prettier --check` on the new and changed files.

Decisions:

- Plugins expose source types for typechecking (`types: ./src/index.ts`) while runtime still uses `dist`; core already did this.
- The runner treats a probe with no response or an error as unable to support `not_reproduced`, so a plugin that swallows an error cannot silently pass a rule.
- `ProbePlugin.permissions` are enforced per target as well as per plugin: calling a target the manifest omits marks that plugin's result `not_tested`.
- The route judge treats any 2xx–4xx answer to anon as a bypass except 401, 403 and 405. That includes 404, because the flawed fixture route looks the row up as anon, RLS hides it and the route returns 404 — it still ran without a session.
- The plugin `digest` in the probe result hashes the manifest (id, version, handles, permissions), not the code, for now. A code digest belongs with packaging and is left for U6/U10.

Loose ends:

- `role_access` plans a persona named `vr_<role>`, so only `role: admin` matches the seeded `vr_admin`. The fixtures do not use `role_access`, so the gate does not exercise it.
- No CI `fixtures` job or `pnpm fixtures` script yet; that is U4, along with starting the Next app for the route probes.
- The full gate (100% flaws, 0 false failures, under 60 s per variant) has not been run.
- Receipt signing and the DSSE envelope stay in U6; this unit writes the unsigned predicate only.

### U4 M3 gate (fixtures 100% / 0)

Plan:

- Add the fixture Next app to the pnpm workspace so its dependencies install with the repo.
- Add `fixtures/harness.ts`: local Supabase settings, database reset, base plus override SQL, app directory preparation, Next dev server start/stop, and expected-outcome comparison helpers.
- Add `fixtures/gate.test.ts`, gated by `VR_FIXTURES=1`: one case per variant and twin that runs the full `verifyContract` pipeline against the variant's contract and compares every rule with `expected.json`. Also assert every rule has an outcome and each variant finishes in under 60 seconds.
- Add `pnpm fixtures` at the root and a CI `fixtures` job with `timeout-minutes: 20`.
- Fix what the gate exposes, then run the full checks and the gate; tick with evidence.

Done:

- Added the fixture Next app (`fixtures/expenses/base/app`) to the pnpm workspace, so the repo install brings in `next`, `react`, `@supabase/ssr` and `@supabase/supabase-js` for it. Removed its `build` and `start` scripts, so `pnpm build` still only builds the product packages. `pnpm dev` in that folder works as the README says.
- Added `fixtures/harness.ts` with the shared local-Supabase settings, database reset, base plus override SQL, scratch app directory (with the installed dependencies linked in), Next dev server start/stop on a free port, contract and expected-file readers, an auth health wait, and the outcome comparator. The pipeline integration test now uses the same helpers instead of keeping its own copies.
- Added `fixtures/gate.test.ts`, gated by `VR_FIXTURES=1`. For each of the eight variants it resets the database, applies base and override, starts the fixture app, runs `verifyContract` with the four probe plugins, and compares every rule with `expected.json`. It also checks that the receipt has exactly one outcome per contract rule, that no fixed twin reports `proven_fail`, and that the slowest case stays under 60 seconds.
- Added `fixtures/harness.test.ts` (4 tests) for the comparator: a match, a wrong outcome, a missing rule and an unexpected rule.
- Added `pnpm fixtures` at the root and a CI `fixtures` job: `ubuntu-latest`, `timeout-minutes: 20`, Supabase CLI setup, `supabase start`, then `pnpm fixtures`. No scheduled run and no paid API.
- Added `tsconfig.fixtures.json` and folded it into `pnpm typecheck`, so the gate, harness and their tests are typechecked. The fixture app source stays out of that config.
- Fixed the first flaky gate runs: the PostgREST readiness poll did not catch its own 2 second timeout, and a cold auth container could time out on the first persona. The poll now retries and the gate waits for `/auth/v1/health` before a run.

Evidence:

- `pnpm typecheck` — all workspaces plus `tsc -p tsconfig.fixtures.json` pass.
- `pnpm lint` — clean.
- `pnpm test` — 14 files, 152 tests pass; the 11 integration tests and 8 gate tests skip without their environment variables.
- `pnpm build` — all packages and `apps/web` build.
- `pnpm fixtures` — 8 of 8 variants pass. The four flawed twins report the seeded flaw as `proven_fail`, all four fixed twins report zero `proven_fail`, every rule matches `expected.json`, and no rule is `not_tested`. The whole file takes 18–19 s and the slowest variant 2.7 s, against the 60 s limit. Three consecutive full runs passed after the readiness fix.
- `pnpm test:integration` — 11 tests pass after moving to the shared harness.
- `pnpm i --frozen-lockfile` — the lockfile is up to date.
- The fixtures job has not been observed on GitHub yet; this session only pushed `build`.

Decisions:

- The gate is a Vitest file rather than a separate script, so it shares the TypeScript setup, `@validationroom/core` alias, per-test timeouts and failure output with the rest of the suite. `pnpm test` skips it unless `VR_FIXTURES=1`.
- Each variant runs under `next dev`, not `next build && next start`. Route auth behaves the same, and dev keeps every variant far under the 60 second limit. A production build can be added if the gate later needs to test build behaviour.
- The 60 second assertion covers the whole case (reset, SQL, server start and verify), not just the probes, because that is what CI waits for.
- The fixture app is a workspace package so `pnpm i` installs its dependencies in both places. Its build scripts are gone so a test app is never shipped or built by the root build.

Loose ends:

- One Next dev server starts per variant. That is fine locally and in CI; only the route-unauth twin actually needs a different server, and reusing one would add more state to reason about.
- `discoverApiRoutes` expects the Next `app/` folder itself, but the CLI `--app-dir` help says "folder that contains the app/ directory". The gate and the integration test pass the app folder, so the gate is unaffected. Worth fixing in the quality passes.
- The CI `fixtures` job pulls the Supabase images on every run (roughly 5–8 minutes before the gate starts). No paid API and no scheduled run, so the only cost is runner minutes per PR.

### U5 W1 website

Plan:

- Add Tailwind, the `geist` fonts and MDX to `apps/web`; build a monochrome theme (dark by default) with a header, footer and a theme toggle that applies before first paint.
- Write the home page from the brief: hero with a tabbed CLI/Claude Code/Action block and copy buttons, the why-it-exists prose, the four-step sequence, a sample receipt and a plugin snippet.
- Add `/docs` (MDX quickstart), `/spec` (render `SPEC.md`, copied at build time so the repo stays the source of truth), `/plugins` (static placeholder registry data, labelled as example data) and `/r/[id]` (sample receipt shared with the home page; other ids 404).
- Add `apps/web/vercel.json` limiting deployments to `main`, and keep the build static.
- Check the sample receipt against `spec/receipt.schema.json` in a small test, run `pnpm --filter web build`, render every page and check the layout rules at 375px and the website copy rules.

Done:

- Kept the structure of the wip autosave `fbfebc5` after review: Tailwind plus the `geist` fonts and MDX, a dark-by-default monochrome theme with a pre-paint theme script, the header/footer/theme toggle, and all five pages.
- Home (`/`) follows the brief: hero with the exact headline and subhead, the tabbed CLI/Claude Code/GitHub Action block with copy buttons, three paragraphs on why it exists, the four-step run sequence, the sample receipt (shared component, labelled Example), a plugin snippet and the footer. `Docs` is the filled button and `GitHub` the outline one.
- `/docs` is MDX (quickstart, contract example, the five rule types, a verify walkthrough, outcomes, plugin guide, fixtures). It says plainly that `init`, `check` and `publish` are still being built.
- `/spec` renders the repository's `SPEC.md`. A build script copies it into a gitignored `apps/web/content/` folder, so the repo file stays the source of truth.
- `/plugins` lists the five first-party plugins from typed placeholder data, labelled as example data until M6.
- `/r/[id]` renders the sample receipt with the shared component, the independence panel, the verify-yourself box and the scope note. Only the sample id exists (`dynamicParams = false`); anything else is a 404.
- `apps/web/vercel.json` sets `git.deploymentEnabled` to `{"*": false, "main": true}`. Nothing was deployed.
- Fixed a 375px overflow in the code tab bar: the tab list is now `min-w-0 overflow-x-auto`, so it scrolls instead of pushing the copy button out of the card.
- Fixed a 375px overflow in the receipt panels: the grid is now `grid-cols-1` (`minmax(0,1fr)`), so the long `check` command scrolls inside its `pre` instead of widening the page.
- Fixed the axe findings: scrollable regions (`pre`, the receipt table wrapper, the prose tables) are keyboard focusable, the receipt headings run h2 then h3, and the empty header row in the SPEC.md §2 table is dropped when rendering the spec page.

Evidence:

- `pnpm typecheck` — all workspaces plus the fixtures config pass.
- `pnpm lint` — clean.
- `pnpm test` — 16 files, 160 tests pass (including 4 web format tests and 4 sample-receipt tests); the 11 integration and 8 gate tests skip without their environment variables.
- `pnpm build` and `pnpm --filter web build` — all packages and the site build; all 9 routes prerender as static or SSG.
- `next start` plus curl: `/`, `/docs`, `/spec`, `/plugins` and `/r/vr_01JEG9ZK4T7Q2W8N5X3B6C0D1E` return 200; `/r/nope` returns 404.
- Playwright (chromium) at 375×812: `document.documentElement.scrollWidth` is exactly 375 on all five pages, so no horizontal overflow. CLS measured with a PerformanceObserver is 0.0000 on every page, before and after the theme script.
- axe-core (via `@axe-core/playwright`) at 375px: 0 violations on all five pages in dark mode and on the home page in light mode.
- Lighthouse 12 (mobile form factor, the default): home 98/100/100, docs 98/100/100, spec 97/100/100, plugins 98/100/100 and the receipt page 98/100/100 for performance/accessibility/best-practices. All are above the 95 target.

Decisions:

- The 375px, CLS, axe and Lighthouse checks need a browser, which is not a repo dependency. I ran them with Playwright and Lighthouse from the pnpm store plus a throwaway project in the system temp directory. Nothing was added to the workspace and no global tool was installed.
- Placeholder registry data is a typed TS module (`apps/web/lib/registry.ts`) built on `PluginManifest`, not a JSON file, because the live index arrives in M6. The page labels it as example data.
- The receipt page only accepts the sample id for now; M6 wires it to the log API.
- The empty header row in SPEC.md §2 is removed during rendering of the spec page. SPEC.md itself is unchanged.

Loose ends:

- The Lighthouse runs are against `next start` on this machine. Vercel numbers may differ.
- Vercel Web Analytics is allowed by the issue but not added; there is no analytics on the site.
- The sample receipt's "expires in N days" line is computed at build time, so it ages with each build.
- On narrow screens the code tabs scroll horizontally instead of wrapping.
- `/plugins` and `/r/[id]` stay placeholder data until M6.

### U6 M5 receipts, check, action

Plan:

- `packages/sign`: build the in-toto statement for a receipt, the DSSE envelope and its pre-authentication encoding, a `Signer`/`Verifier` interface with an ed25519 test signer, and Sigstore keyless sign/verify (bundle) behind that interface. Local receipts stay `local-unsigned`.
- Extend the receipt builder with `attestation`, `target` and `runner`, so a CI run marks the predicate `sigstore` before it is signed.
- CLI: `verify --sign` writes the Sigstore bundle next to the predicate; `check <file|id>` verifies the signature, compares the subject commit with HEAD and checks the 30-day expiry, with `--now` and `--commit` for tests; `publish` posts a signed bundle to the log.
- Action: rewrite `action/action.yml` as a composite that starts Supabase and the app, runs verify, comments the report on PRs, uploads the receipt and fails on `proven_fail`; `publish` only from main.
- Tests: statement and envelope round trip plus tampering, check valid/stale/expired/invalid with injected time and commit, CLI commands with a stub fetch, and the action YAML inputs.
- Run typecheck, lint, test and build; tick with evidence.

Done:

- `packages/sign` now builds the receipt envelope. `buildStatement` wraps a receipt in an in-toto Statement v1 with predicate type `https://validationroom.com/spec/receipt/v0.1`; the subject is `<repo>@<commit>` and its sha256 binds the receipt's subject block through canonical JSON. `dsse.ts` implements the DSSE pre-authentication encoding, the envelope, `Signer`/`Verifier` interfaces, `signEnvelope` and `verifyEnvelope`.
- Sigstore keyless signing and verification sit behind those interfaces in `sigstore.ts`: `signReceiptWithSigstore` calls `attest`, `createSigstoreVerifier` calls `verify`, both import `sigstore` lazily so local runs never load it. `receipt-file.ts` reads either a receipt predicate or a Sigstore bundle around one, and `check.ts` checks the signature, the 30-day expiry and the commit.
- Core: `buildReceipt` takes an `attestation`; `verifyContract` takes `target`, `runner` and `attestation` and passes them to the receipt and the report.
- CLI: `verify --sign` writes `receipt.dsse.json` next to the predicate and marks it `sigstore`; `--target local|ci` defaults to `ci` when `GITHUB_ACTIONS=true`. `check <file|id>` prints the subject, signature, expiry and result, and exits 1 when stale, expired or invalid. `publish --receipt <bundle>` posts a signed receipt to `/api/log`.
- Action: `action/action.yml` is now a composite. It starts Supabase, exports the URL and anon key, installs dependencies, starts the app on `app-url`, runs `verify --sign --target ci`, comments `.validationroom/report.md` on the PR, uploads the receipt and report, publishes only from `main` after a successful verify, and fails the job when verify failed. `publish`, `contract` and `app-start-command` are the required inputs; `app-url`, `install-command`, `cli-command`, `log-url` and `node-version` have defaults.
- Tests: 33 in `packages/sign` (statement, DSSE with an ed25519 test signer including tampering and wrong key, receipt file, check valid/stale/expired/invalid), 12 in `packages/cli` (log fetch, file and id targets, output formatting, publish), and 8 in `action/action.test.ts` for the YAML.

Evidence:

- `pnpm typecheck` — all workspaces pass, including `tsc -p tsconfig.fixtures.json`.
- `pnpm lint` — clean.
- `pnpm test` — 23 files passed, 2 skipped; 213 tests passed, 19 skipped (the integration and gate tests).
- `pnpm build` — all packages and `apps/web` build.
- `pnpm fixtures` — 8 of 8 variants still pass after the core receipt changes (19.4 s).
- CLI smoke test with a real receipt file: `check --commit <subject>` exits 0 with `Result: valid`; a different commit exits 1 with `Result: stale`; `--now 2027-02-01` exits 1 with `Result: expired`.
- `pnpm exec prettier --check` clean on the new and changed files.

Decisions:

- The in-toto subject digest binds the receipt's subject block, not a source-tree hash. The action does not have a tree hash to attest, and the receipt already binds commit, schema and contract.
- `check` treats an unsigned local receipt as valid with a note, because SPEC §8 says a local receipt is useful to the developer. A receipt marked `sigstore` needs both a bundle and a verifier; a bundle that fails verification is `invalid`, never `stale`.
- Expiry is inclusive: at `expires_at` the receipt is expired. Staleness accepts short commits only down to seven characters.
- `check <id>` expects `GET /api/verify?id=` to return the receipt, or `{ receipt, bundle }`, and `publish` POSTs the Sigstore bundle to `/api/log`. M6 implements both routes; the clients are tested with a stub fetch.
- `sigstore` is pinned to 4.1.1 because 5.x needs Node 22.22 or newer and CI uses Node 20.
- The action does not set up a package manager, so it works with any project. `install-command` defaults to `npm ci`; pnpm users set it to `pnpm i --frozen-lockfile`.
- The service-role key and database URL are read inside the verify step and never exported to the app's environment. Only the URL and anon key are shared.

Loose ends:

- The Sigstore sign and verify wrappers have not run against the real Fulcio and Rekor: there is no OIDC identity on this machine. The DSSE and bundle handling around them is tested, and the runbook says this path only runs in GitHub Actions.
- The action's PR comment and fail-on-flaw behaviour have not been observed on GitHub. The YAML is tested, but no workflow uses it yet.
- `check <id>` and `publish` are client-side until M6 builds the API routes.

### U7 M4 multi-vendor AI (mock provider)

Plan:

- `packages/ai`: a small `ModelClient` interface over the AI SDK and Gateway, vendor/model defaults with env overrides, a file-backed prompt cache, a cost log and independence detection.
- Rules: every vendor model sees only the app model and returns candidate rules; merge agreement, turn conflicts into plain-English questions, cache by app-model hash and keep rules already in the contract.
- `validationroom init`: discover, propose, ask the questions, write `validationroom.yaml`; re-runs reuse the cache and only ask about new targets.
- Hypotheses: validate each proposal by planning it through the plugin that handles the rule; merge across vendors; keep advisory concerns only when at least two vendors raise them.
- Explain: one cheap model writes a summary and a fix prompt per `proven_fail`, from the judged results only.
- Wire hypotheses, independence, advisories and the explanation into `verifyContract`, the report and the CLI; log token cost to `.validationroom/cost.json`.
- Tests with mock clients: merge/questions, hypothesis validation, advisory threshold, independence, cache, cost, explain, init, and a test that model output cannot change a judge outcome.
- Run typecheck, lint, test and build; tick with evidence.

Done:

- Built `packages/ai` around a `ModelClient` interface. The AI SDK adapter uses `generateObject` with a JSON schema for structured answers and `generateText` otherwise; the Gateway key covers every vendor and direct Anthropic, OpenAI or Google keys work without it. Every configured vendor proposes rules and hypotheses, and one cheap vendor (default the first configured) explains.
- Added the rules step: each model sees only the app model, candidates are validated, rules are merged per target, agreements are kept and disagreements become plain-English field questions. A rule only one vendor suggested is a question that defaults to no.
- Added `validationroom init`: discover, propose, ask, write `validationroom.yaml`. Proposals are cached by app-model hash, and rules already in the contract are kept, so a re-run only asks about new targets.
- Added hypotheses: each proposed case is kept only when it changes what the handling plugin plans, then merged across vendors. Cases that cannot map, and concerns shared by two or more vendors, become advisory items.
- Added explain: one cheap model writes a summary and a fix prompt per `proven_fail`, from the judged results only.
- Added independence detection (contract builder, commit trailers, agent files) and the receipt block with every model's roles and `cross_vendor`.
- `verifyContract` now takes hypotheses, advisories, independence and report prose. `verify` wires them in when model keys exist, and model cost goes to `.validationroom/cost.json`.

Evidence:

- `pnpm typecheck` — all workspaces and the fixtures config pass.
- `pnpm lint` — clean.
- `pnpm test` — 36 files, 278 tests passed, 19 skipped (the integration and gate tests).
- `pnpm build` — all packages and `apps/web` build.
- 59 tests in `packages/ai`: merge and questions, invalid candidates, hypothesis mapping and the two-vendor advisory threshold, independence and the two-vendor minimum, cache hits and persistence, the cost log, explain filtering, init caching and existing-contract filtering, config with any two vendor keys, and the AI SDK adapter against `MockLanguageModelV3`.
- A core runner test proves that a hypothesis can add a planned probe but cannot change the judge's outcome.

Decisions:

- AI SDK 6 with provider packages 3.x, because AI SDK 7 requires Node 22 and CI uses Node 20.
- Prompt caching is the file cache in `cache.ts`, keyed by model, role, system, prompt and schema. It works the same for every vendor, and a cached call does not append to the cost log.
- Both vendors propose rules and hypotheses; the explain vendor is `VR_EXPLAIN_VENDOR` or the first configured.
- Rule identity is the rule type plus its target (table, bucket or route), so `private` and `route_auth` rules are split per target before merging.
- Hypotheses are parameters only. The runner passes them to `plan()` and the judge never sees them.
- Advisory items are receipt results with ids `advisory-1…`, so they never overwrite a contract rule's outcome.
- `init` keeps the rules in an existing contract and only asks about targets it does not cover.

Loose ends:

- The real-vendor acceptance (init on each flawed fixture with real models) was not run: no API keys exist tonight. The merge, question and init paths are covered by mock clients.
- Default model ids are the cheapest known at the time of writing and may need updating; `VR_MODEL_<VENDOR>` overrides them.
- The CLI's AI path (hypotheses, explain and independence in verify) has no end-to-end test against a live model for the same reason; its pieces are tested in `packages/ai`.

### U8 M6 log, verify, registry, stats

Plan:

- Add the local Supabase migration: an append-only `receipts` table (chain fields, the signed bundle, a unique `prev_hash` for optimistic appends) and `log_heads`; RLS allows select only, so update and delete are denied.
- Add the log core in `apps/web/lib/log`: canonical entry hash and chain check, repo-to-identity match, a rate limiter, an append that retries a chain conflict, and the publish, verify and stats logic as plain functions with injected stores and verifiers.
- Add the Supabase-backed store and API routes: `POST /api/log`, `GET /api/verify`, `GET /api/registry`, `GET /api/stats`, `GET`/`POST /api/log/head`; wire `/r/[id]` and `/plugins` to the log and the registry.
- Add the daily log-head workflow (the only scheduled job) with a timeout and concurrency, and keep `vercel.json` production-only.
- Test: unsigned and forged receipts rejected, identity mismatch rejected, rate limit, hash-chain tamper (edited row, and a recomputed hash that breaks the next link), verify states and stats.
- Run typecheck, lint, test and build; tick with evidence.

Done:

- Added the local Supabase migration `supabase/migrations/20261211000000_receipts.sql`. `receipts` is append-only with the chain fields, the signed bundle, and a unique `prev_hash` so two concurrent appends cannot share a head. `log_heads` records published heads. RLS allows select only, and a trigger refuses update and delete even for the service role.
- Added the log core in `apps/web/lib/log`: the canonical entry hash (over the row, its bundle and the row before it), the chain check, the repo-to-identity match, a fixed-window limiter, an append that retries a chain conflict, the publish handler (signature, then identity, then per-IP and per-repo limits), the verify logic (inclusion, signature, expiry, staleness) and the stats.
- Added the Supabase store with an anon read client and a service-role write client. The environment is read per request, so a build needs no database.
- Added the routes `POST /api/log`, `GET /api/verify`, `GET /api/registry`, `GET /api/stats` and `GET`/`POST /api/log/head`. `/r/[id]` now reads the log instead of the sample receipt, and `/plugins` serves the registry.
- Added the daily log-head workflow, the only scheduled job, with a concurrency group and `timeout-minutes`. `vercel.json` already limits deployments to `main` from U5.
- Added 41 unit tests (9 chain and append, 15 publish/identity/limiter, 9 verify, 4 stats, 4 log env) and one gated Supabase integration test.

Evidence:

- `pnpm typecheck` — all workspaces plus the fixtures config pass.
- `pnpm lint` — clean.
- `pnpm test` — 39 files passed, 3 skipped; 319 tests passed, 20 skipped (19 integration/gate, 1 log integration).
- `pnpm build` — all packages and `apps/web` build; the API routes and `/r/[id]` are dynamic.
- `supabase migration up` applied the migration to the local instance.
- `VR_INTEGRATION=1` against local Supabase: concurrent appends both stored, the chain verifies, an identical republish returns its row, the head is recorded once, anon can read but not insert, and update and delete are refused for the service role.
- `next start` against local Supabase: `/api/registry` 200, `/api/log/head` 200 with `chain_ok: true` and a head equal to the published head, `/api/stats` 200, `/api/verify?id=vr_NOPE` 404, a real `/r/<id>` 200, `/r/vr_NOPE` 404, an unsigned bundle 400, `POST /api/log/head` with the secret idempotent. A real id returned `status: invalid` with "the signature did not verify: invalid bundle" while inclusion passed, because the row holds a test bundle, not a real Sigstore signature.

Decisions:

- No hosted Supabase project was created or changed. The runbook forbids it, so the M6 table is delivered as a local migration and deploying it is left to the owner.
- The table stores the Sigstore bundle as well as the receipt, because `/api/verify` has to check the signature again. The bundle is part of the entry hash.
- The entry hash normalises `created_at` to an ISO string, because Postgres returns a timestamptz in another but equal form (`+00:00` instead of `Z`).
- The log id is the receipt's run id. Republishing the identical receipt is idempotent (200); the same id with different content is 409.
- Staleness in `/api/verify` means a newer receipt for the same repo at another commit, since the API cannot know the app's current commit. Expired and stale are not "invalid"; only a failed check is.
- Rate limits use one limiter, 30 an hour per key, keyed by repo and by caller address. The address is counted before the signature check so verification work is bounded; the repo after the identity match.
- `/r/[id]` shows the receipt, the chain inclusion, the entry hash and the signing identity, and links to `/api/verify` for the live signature check: fetching the Sigstore trust root on every page view would be slow.
- `npm_downloads` is `null` in `/api/stats` because it comes from the npm registry, not the log. The registry stays a typed module, and `/api/registry` serves it.

Loose ends:

- The rate limiter is in memory, so each server instance counts separately.
- The daily workflow has not run on GitHub; nothing is deployed. It calls `POST /api/log/head` with `LOG_HEAD_SECRET`, and `LOG_URL` is a repository variable.
- The published head lives in the same database as the log. That is enough to detect an edited row through the chain, but a rewritten head would need the head copied outside the database, which a real deployment should do.
- The row-level tamper test is the TS chain test; the database trigger prevents the tampering itself, and the integration test checks that it does.
- A server needs `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`. Without them the pages say the log is offline and the routes answer 503.

### U9 M7 MCP server

Plan:

- `packages/mcp`: a `createServer(workspace)` library on the MCP SDK, with the five tools `vr_init`, `vr_answer_question`, `vr_verify`, `vr_get_report` and `vr_get_fix_prompts`, over stdio or an injected transport.
- Init is a suspended session: `vr_init` starts the CLI init with an `ask` that parks on a promise; each `vr_answer_question` resolves one question and returns the next, or the finished summary. Answers are required, so a question is never auto-answered.
- `packages/cli`: a `mcp` subcommand that wires the workspace to the existing `runInitCommand` (with the parking ask) and `runVerify` (with captured output, so nothing writes to the MCP stdout channel). `packages/mcp` never depends on the CLI, so there is no cycle.
- Report tools read `.validationroom/report.md`; fix prompts are parsed from its Explanation section.
- Tests: an in-process MCP client over `InMemoryTransport` covering init → questions → answers → verify → report → fix prompts, plus session edge cases, a missing report, and the parser.
- Docs: `docs/mcp.md` with setup for Claude Code, Cursor and OpenCode, the tools, the environment and an example session labelled as an example.
- Run typecheck, lint, test and build. The live Claude Code acceptance needs a model key and Claude Code, so record what could not run.

Done:

- Added `packages/mcp` as a library: `createServer(workspace)` registers the five tools on the MCP SDK's `McpServer`, and `serveStdio` connects the stdio transport. The workspace interface keeps the package free of a CLI dependency, so the CLI can depend on it without a cycle.
- Init is a suspended session (`InitSession`): the driver's `ask` parks on a promise, `vr_init` returns the waiting question, and `vr_answer_question` resolves it and returns the next question or the finished summary. Answers are required (min length 1) and there is no default path, so no question is ever answered for the user. A repeated `vr_init` while waiting returns the same question; a `vr_init` after completion starts a new run.
- `vr_verify` runs the existing CLI verify with captured output (nothing writes to the stdio channel), `vr_get_report` reads `.validationroom/report.md`, and `vr_get_fix_prompts` parses the Explanation section of the report.
- The CLI has an `mcp` subcommand (`runMcpCommand`). `createCliWorkspace` wires init and verify to `runInitCommand` and `runVerify` and maps `RuleQuestion` to the MCP question shape. `main.ts` imports the command lazily to avoid a module cycle.
- Docs: `docs/mcp.md` covers Claude Code, Cursor and OpenCode setup, the settings, the tools and an example session labelled as an example.

Evidence:

- `pnpm typecheck` — all workspaces plus the fixtures config pass.
- `pnpm lint` — clean.
- `pnpm test` — 43 files passed, 3 skipped; 341 tests passed, 20 skipped. New: 19 MCP tests (9 server over an in-process MCP client, 6 session, 4 parser) and 3 CLI wiring tests.
- `pnpm build` — all packages and `apps/web` build.
- Stdio smoke test of the built CLI: an initialize handshake and `tools/list` over stdin/stdout returned the five tools with their JSON schemas and wrote nothing to stderr.
- `pnpm exec prettier --check` clean on the new and changed files.

Decisions:

- `packages/mcp` is a library, not a bin. The `validationroom mcp` entry point lives in the CLI, which matches SPEC J2 (`npx -y validationroom mcp`) and avoids a CLI↔MCP dependency cycle.
- Init goes through the same `runInit` as the terminal command. Only the way the answer arrives changes, so merge and cache behaviour cannot drift between CLI and MCP.
- The report tools read the report file rather than a separate store, because the fix prompts are already in its Explanation section.
- The MCP tests use an in-process client over `InMemoryTransport` with a fake workspace, because a real run needs Supabase, a Next server and model keys. The session and parser have their own unit tests.

Loose ends:

- The acceptance transcript (Claude Code on `isolation-broken`: init → the human confirms → verify `proven_fail` → fix → re-verify `not_reproduced`) was not recorded: it needs a model key and a live Claude Code session. The MCP layer is tested in-process, and the docs example is labelled as an example.
- Init state lives in the server process, so a client restart loses a pending init. Re-running `vr_init` reuses the rules cache and only asks about new targets.
- `vr_get_fix_prompts` has nothing to show when verify ran without model keys, because the explanation is the only source of fix prompts.

### U10 M8 advisory plugin, SDK docs, threat model

Plan:

- Check splinter's licence. It is the PostgreSQL licence (permissive), so vendor its lint SQL with the notice and attribution instead of rewriting the lints.
- Add advisory plugin types to core (SPEC §9) and a runner that can only ever emit `advisory` items, with a read-only local database context for SQL-based lints.
- Build `vr/splinter` on the vendored lints, map each finding to an advisory, wire it into verify and register it as available.
- Add `examples/plugin-hello` as a workspace package with a test that runs it end to end through the runner.
- Write the plugin SDK guide, the threat model (with the CMA s.3A posture), the receipt format doc and `docs/launch.md`; link the guide and threat model from the site.
- Run typecheck, lint, test and build; tick with evidence. Nothing is published or deployed.

Done:

- Checked splinter's licence first: it is the PostgreSQL Licence, which is permissive and compatible with this Apache-2.0 project. So I wrapped it instead of rewriting the lints. `plugins/splinter/splinter.sql` is the vendored lint query with an attribution header, and `LICENSE-splinter` carries Supabase's notice.
- Added advisory plugin support to core: the `Advisory`/`AdvisoryPlugin` types from SPEC §9, a runner, and a read-only query context. The runner can only produce `advisory` receipt items; a crashing plugin becomes one note; a bad finding is skipped. The receipt now names the advisory plugins next to the probe plugins.
- The advisory query opens a short connection, sets the session and transaction read-only, applies a 60 second statement timeout and rolls back. A plugin that commits inside its SQL still cannot write afterwards.
- Built `vr/splinter`: it runs the vendored lints and maps each row to `splinter:<cache_key>` with the title, level, detail and remediation. The CLI runs it during verify, and the registry entry is now available rather than planned.
- Added `examples/plugin-hello`, a small probe plugin for `private`, as a workspace package with tests that drive the real runner: a leak is `proven_fail`, an empty response is `not_reproduced`, and a thrown request is `not_tested`.
- Wrote `docs/plugin-sdk.md`, `docs/threat-model.md` (including the CMA section 3A posture), `docs/receipt-format.md` and `docs/launch.md`. Added `/docs/plugin-sdk` and `/docs/threat-model` to the site and linked them from `/docs`, because SPEC §13.8 asks the site for them.
- Added Vitest aliases for the plugin sources, so a clean checkout (no `dist/`) runs the CLI tests the same as a built one.

Evidence:

- `pnpm typecheck` - all workspaces and the fixtures config pass, including the new splinter and example packages.
- `pnpm lint` - clean.
- `pnpm test` - 46 files passed, 3 skipped; 356 tests passed, 20 skipped. New: 7 advisory runner and query tests, 4 splinter tests, 1 receipt test for advisory plugin ids, and 3 example plugin tests.
- `pnpm build` - all packages and `apps/web` build; `/docs/plugin-sdk` and `/docs/threat-model` prerender as static pages.
- `pnpm fixtures` - 8 of 8 variants pass in 30.6 s after the verify changes.
- Splinter against the running local Supabase, through `createReadOnlyQuery`: 8 findings (unindexed foreign key, auth RLS init plan warnings, a mutable function search path). A `create table` through the same context was refused as read-only.
- `pnpm exec prettier --check` clean on the new and changed files.

Decisions:

- Wrapping splinter needs database access, which the one-argument `analyse(model)` sketch in SPEC §9 does not have. The plugin interface is `analyse(model, context)`, where the context exposes read-only SQL. The model is still passed, and a plugin that needs no database ignores it.
- Advisory findings are ordinary receipt results with the `advisory` outcome, not a separate array. That reuses the existing summary and keeps them visibly unable to replace a rule result.
- The example is a probe plugin rather than an advisory one, because the probe half is the larger interface and the runner test is the useful end-to-end check.
- The example third-party plugin lives in `examples/` in this repo. The issue says a separate repo, but the registry is a typed module in v0.1 and the runbook names `examples/plugin-hello`.
- The site pages are summaries. The repository documents are the full versions.

Loose ends:

- Publishing to npm and tagging `v0.1.0` were not done: the runbook says not to publish. `docs/launch.md` lists them with the deploys.
- The splinter SQL is vendored at the current upstream version. Updating it means replacing the file.
- Advisory plugins run in the CLI verify path only. `pnpm fixtures` calls `verifyContract` without them, so the gate does not exercise splinter.
- Splinter can be noisy, for example one auth-RLS-init-plan warning per policy. There is no suppression list yet.
- The real-model runs and the MCP acceptance transcript still need model keys and a live Claude Code session, as recorded in U7 and U9.

### U11 Quality pass 1 (SPEC §13)

Plan:

- Run `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, plus `pnpm fixtures` and `pnpm test:integration` since Docker and local Supabase are up, to have fresh evidence for the criteria.
- Check SPEC §13 criteria 1–8 one by one against the tree and those runs, and record each as met, not met or not testable tonight with the command or reason.
- Fix the not-met items that can be fixed tonight; known candidates are the `--app-dir` help text (it says "folder that contains app/" but discovery expects the app folder itself) and anything the criteria sweep turns up in docs, CLI or registry.
- Re-run the checks after the fixes, record the evidence, tick the unit.

Done:

- Ran the full checks and both local extras (`pnpm fixtures`, plus a one-off CLI run), then checked SPEC §13 one criterion at a time:

| # | Criterion | Status tonight | Evidence |
|---|---|---|---|
| 1 | Accuracy: 8 fixtures, every seeded flaw `proven_fail`, 0 false failures | Met | `pnpm fixtures`: 8 of 8 variants pass in 21.2 s, each rule compared with `expected.json`, and the gate fails on any `proven_fail` in a fixed twin |
| 2 | Onboarding: ≤ 3 commands and ≤ 10 minutes to a first receipt | Partly met; the model step is not testable tonight | The real CLI ran `verify` (1.5 s: 1 proven_fail, 3 not_reproduced, 7 advisory, 0 not_tested) then `check` (exit 0, `Result: valid`) on `isolation-broken/flawed`, 3.7 s including the Next server and seeding. `init` needs keys for two vendors, so the full init → verify path was not timed |
| 3 | Agent flow: Claude Code over MCP fixes a flaw and re-verifies | Not testable tonight | Needs a model key and a live Claude Code session. The MCP server is tested in-process (U9) and `docs/mcp.md` documents the flow |
| 4 | Independence: any 2 of Anthropic, OpenAI and Google, `cross_vendor` recorded | Met in tests; real vendors not testable tonight | `config.test.ts` and `independence.test.ts` cover any two vendor keys, the builder detection and the receipt block with mock clients |
| 5 | `check` validates a published receipt offline (signature) and online (log inclusion), flags stale | Met in code and tests; a real Sigstore signature is not testable tonight | `check.test.ts` covers valid, stale, expired and invalid with an ed25519 test signer; `check <id>` now prints the log inclusion from `/api/verify` and exits 1 when the chain does not include the receipt (5 new tests) |
| 6 | Performance and cost: verify < 5 min in Actions, cached re-verify ≤ 1 model call, cost logged, target < $0.10 | Partly met; the Actions time and the dollar target are not testable tonight | Slowest fixture variant 2.7 s locally; `cached-rerun.test.ts` shows 1 hypothesis call across two runs and 1 explain call; `cost.json` is written by init and verify. No real model spend was possible |
| 7 | Extensibility: a third-party example plugin in the registry runs end to end | Met | `examples/plugin-hello` runs through the real runner in its tests, and it is now a third-party entry in `apps/web/lib/registry.ts`, served by `/api/registry` and shown on `/plugins` |
| 8 | Docs: quickstart, spec, plugin guide and threat model on the site | Met | `/docs`, `/spec`, `/docs/plugin-sdk` and `/docs/threat-model` all build, and the guide and threat model are linked from `/docs` |

- Fixed the not-met items that could be fixed tonight:
  - `--app-dir` now accepts the Next `app/` folder or the project folder that contains it, matching the help text (`discover/routes.ts`, one test).
  - `check <id>` keeps the log inclusion result, prints it, and fails when the chain does not include the receipt (`check-command.ts`, `main.ts`, five tests).
  - The example plugin is listed in the registry as a third-party entry (registry, `/plugins`, `/api/stats`, one test).
  - The quickstart no longer says `init`, `check` and `publish` are being built.

Evidence:

- `pnpm typecheck` — all workspaces and the fixtures config pass.
- `pnpm lint` — clean.
- `pnpm test` — 46 files passed, 3 skipped; 364 tests passed, 20 skipped.
- `pnpm build` — all packages, plugins and `apps/web` build.
- `pnpm fixtures` — 8 of 8 variants pass in 21.2 s.
- CLI smoke run (temporary test file, deleted): `node packages/cli/dist/cli.js verify` on `isolation-broken/flawed` exits 1 with 1 proven_fail and 0 not_tested; `check` on the written receipt exits 0 with `Result: valid`; 3.7 s in total.
- `pnpm exec prettier --check` on the changed files.

Decisions:

- The CLI smoke run was not committed: it needs Supabase and a Next server, the gate already covers the pipeline, and the CLI argument handling is covered by unit tests.
- "Met" means it was exercised tonight, "met in tests" means only a mock or test signer could stand in for a real vendor or Sigstore, and "not testable tonight" means it needs keys, GitHub or Claude Code.

Loose ends:

- Criteria 2 (`init` half), 3, 4 with real vendors, 5 with a real Sigstore identity and 6 on GitHub Actions and real spend still need the owner's keys, a GitHub run or a Claude Code session.

### U12 Quality pass 2 (fresh eyes)

Plan:

- Fresh-eyes sweep of docs, CLI messages, package metadata and tests; fix what it finds in small commits.
- De-duplicate `isRecord` and `trimSlash` inside the CLI, and `isRecord` inside `packages/sign`.
- Fix the publish command: read the env var its error message names, and use `--log-url` like `check`.
- Test the untested helpers: git remote parsing, `clientIp`, and `daysUntil` around the day boundary.
- Correct stale docs and comments: fixtures README, launch checklist, receipt format, verify and MCP app-dir descriptions.
- Add the Apache-2.0 licence field to the package manifests, and make `test:integration` run every integration test.
- Run typecheck, lint, test and build, then self-review the diff.

Done:

- Fresh-eyes pass over the docs, CLI messages, package metadata and tests. Fixed what it found:
  - The CLI had three copies of `isRecord` and two of `trimSlash`; they now live in `packages/cli/src/util.ts`. `packages/sign` had three copies of `isRecord`; they now live in `packages/sign/src/util.ts`.
  - `publish` told the user to set `VALIDATIONROOM_RECEIPT` but never read it. It reads it now. Its `--url` flag became `--log-url` to match `check`, and `action/action.yml` passes the new flag.
  - `daysUntil` returned `-0` for a part-day past the expiry, which is equal to 0 but not the same value. It returns 0 now. The new test found this.
  - Remote parsing moved out of `gitRepo` into `parseRemoteUrl` and is tested: ssh and http(s), with and without `.git`, an unreadable remote, and a folder that is not a repo.
  - `clientIp` is tested: the first forwarded address, the `x-real-ip` fallback, an empty forwarded header, and no header at all.
  - `main` is tested: usage with no command, an unknown command, `publish` without a receipt, and `publish` reading the receipt path from the environment.
  - Stale docs and comments: the fixtures README no longer places itself inside `fixtures/expenses`, the launch checklist confirms the site pages instead of asking to add existing ones, the receipt format names advisory plugins, and the `app-dir` wording in `verifyContract` and the MCP tools matches what discovery accepts. The verify doc comment no longer says the receipt is always unsigned.
  - Every workspace manifest now declares `"license": "Apache-2.0"`.
  - `test:integration` now runs every `*integration.test.ts` file rather than only the pipeline one, so the log integration test is reachable from the documented command.

Evidence:

- `pnpm i --frozen-lockfile` - the lockfile is up to date.
- `pnpm typecheck` - all workspaces and the fixtures config pass.
- `pnpm lint` - clean.
- `pnpm test` - 49 files passed, 3 skipped; 377 tests passed, 20 skipped (up from 364).
- `pnpm build` - all packages and `apps/web` build.
- `pnpm fixtures` - 8 of 8 variants pass in 20.0 s.
- `pnpm test:integration` - 11 pipeline tests pass; the log integration test is now picked up by the script and skips without its Supabase env.
- `pnpm exec prettier --check` clean on the changed files.

Decisions:

- The three canonical-JSON helpers stay separate for now (core runner `stableJson`, ai `stableJson`, sign `canonicalJson`). Merging them would change every cached prompt key, manifest digest and statement digest, which is too wide a change for an unattended pass.
- The route judge still counts a 3xx answer to anon as a bypass. A redirect to a login page would then be a false `proven_fail`, but loosening it could also hide a real bypass, so it needs a fixture and a decision rather than a quiet change.
- Licence fields were added, but files lists, repository fields and publish config are left for the owner, as `docs/launch.md` already lists them.

Loose ends:

- The canonical-JSON duplication above.
- A 3xx (for example a redirect to a login page) counts as a route bypass in `vr/next-route-auth`.
- The `receipts-bucket` storage probe uploads a temporary object into a persona's folder and removes it as best effort; a failed removal is not recorded for teardown.
- This checkout's origin remote is `github.com/reynolds-uk/validationroom`, while the README, site and docs link to `github.com/validationroom/validationroom`. Receipts made here name the personal repo until the remote moves.

### U13 Quality pass 3 (clean build)

Plan:

- Do the clean build the unit asks for: `git clean -xfd -e opencode.json`, then `pnpm i`, then the full suite (`typecheck`, `lint`, `test`, `build`) and `pnpm fixtures` and `pnpm test:integration` with local Supabase up.
- Run everything a second time in a row and fix anything flaky or order-dependent it exposes.
- Update the README Status line so it says honestly what exists now and what is still under way.
- Commit the fixes, record the evidence here, tick the unit, push and stop.

Done:

- Ran the clean build the unit asks for: `git clean -xfd -e opencode.json` (node_modules, dist, `.next`, content, tsbuildinfo, Supabase temp), then `pnpm i` (543 packages, all reused from the store, 1.7 s).
- The first clean run failed: `packages/cli/src/mcp-command.test.ts` could not resolve `@validationroom/mcp` because its runtime entry is `dist/index.js` and no build existed yet. Added the missing source alias in `vitest.config.ts`, like the ones for core, sign, ai and the plugins, so the test runs from a clean checkout without a build.
- Updated the README Status line: it said "early development, nothing to install", which no longer describes the repo. It now says the CLI, MCP server, Action, plugins and website are built and tested here, that nothing is published (no npm package, no hosted log), and points at SPEC.md and this file.
- No flakiness appeared in two full consecutive runs.

Evidence:

- Pass 1, from the cleaned tree after the alias fix: `pnpm typecheck` (all workspaces plus fixtures config), `pnpm lint` clean, `pnpm test` 49 files passed + 3 skipped, 377 tests passed + 20 skipped, `pnpm build` all packages and `apps/web` (11 routes), `pnpm fixtures` 8 of 8 variants in 20.2 s, `pnpm test:integration` 11 tests pass.
- Pass 2, immediately after: the same suite again - typecheck, lint, test (377 passed, 20 skipped), build, `pnpm fixtures` 8 of 8 in 19.3 s and `pnpm test:integration` 11 pass.
- Before the fix the clean run reported `Failed to resolve entry for package "@validationroom/mcp"`; after it the file runs 3 tests.
- `pnpm exec prettier --check` clean on README.md and vitest.config.ts.

Decisions:

- "All green twice" means the full suite twice after the clean install. The clean install itself happened once; the second run reuses the built `dist`, which is what a developer's second run looks like.
- The README keeps the same two-paragraph shape and only replaces the Status line, so the rest of the page stays as written.

Loose ends:

- `pnpm i` recreated the ignored `*.tsbuildinfo` files during the runs; they stay untracked.
- The website and log still have no deployment, so the README says nothing is hosted.

### U14 Wrap-up and draft PR

Plan:

- Write the morning summary at the top of this file: what is done, what was not testable tonight, decisions and questions.
- Set the status line to `STATUS: ALL DONE`.
- Run the full checks once more, then commit and push `build`.
- Open a draft pull request from `build` to `main` with the summary as its body. Don't merge it.

Done:

- Wrote the morning summary at the top: what is built, the final evidence, what could not be checked tonight, the main decisions and the open question.
- Set the status line to `STATUS: ALL DONE`.
- Opened draft pull request #11 from `build` to `main` with the summary as its body: https://github.com/reynolds-uk/validationroom/pull/11. It is not merged.

Evidence:

- `pnpm typecheck` — all workspaces plus the fixtures config pass.
- `pnpm lint` — clean.
- `pnpm test` — 49 files passed, 3 skipped; 377 tests passed, 20 skipped.
- `pnpm build` — all packages, plugins and `apps/web` build (11 routes).
- `gh pr create --draft` returned pull request #11.

Loose ends:

- The draft PR is open for review. Merging, deploying and publishing are the owner's calls.

## Decisions

(choices made where the spec was silent)

## Note from review (11 Dec, morning)

Run 3 hit the free model's usage limit partway through U3. Commit `ece54c3` ("wip: autosave after run 3") was saved by the loop script, not by the agent, and has **not** been checked: it may not compile. The next session must treat it as crashed-session work: run the checks, keep what is sound, fix or discard the rest, then carry on with U3. It also started receipt-building code (`verify/receipt.ts`) that belongs to U6. Keep it only if U3 needs it, and leave the rest for U6.

## Questions for morning

- The origin remote in this checkout is `github.com/reynolds-uk/validationroom`, but the README, the site and the docs link to `github.com/validationroom/validationroom`. Should the remote move to the org before any receipts are made? Receipts from this checkout name the personal repo.
