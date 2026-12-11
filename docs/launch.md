# Launch checklist

This is the checklist for shipping v0.1. Nothing in this repository is published or deployed as part of the overnight build. The owner runs these steps.

## Where the build stands

Done in the repository:

- The pipeline: discover, seed, probe, judge, explain, sign and tear down.
- The four probe plugins and the `vr/splinter` advisory plugin.
- The fixture gate: 8 apps, 100% of seeded flaws `proven_fail`, no false failure on a fixed twin.
- Receipt building, DSSE, Sigstore behind an interface, `check` and the GitHub Action.
- `packages/ai` with a mock provider and multi-vendor merging, hypotheses, explain and cost logging.
- The MCP server and its five tools.
- `apps/web`: the log API, verify, registry, stats, `/r/[id]`, the docs, the spec page and the plugins page.
- `apps/web/vercel.json` limited to production builds from `main`.

Not done yet, by design or because it needs the owner:

- A real-model run on every flawed fixture, and the MCP acceptance transcript in Claude Code. Both need model keys and a live agent session.
- The Sigstore sign and verify path against the real Fulcio and Rekor. It needs a GitHub OIDC identity.
- The GitHub Action observed in a real pull request.
- Any deploy: npm, Vercel, Supabase hosted, or the receipt log.
- The `v0.1.0` tag and the GitHub release.

## Before the tag

Repository and CI:

- [ ] Confirm `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build` pass on a clean checkout.
- [ ] Confirm `pnpm fixtures` passes with local Supabase.
- [ ] Confirm the CI workflows have `timeout-minutes` and cancel-in-progress concurrency.
- [ ] Confirm the only scheduled workflow is the daily log-head job.
- [ ] Open the pull request from `build` to `main` and review it.

npm:

- [ ] Decide the package names and versions for the CLI, MCP, core and the plugins.
- [ ] Check each `package.json` has a licence, repository, files list and publish config.
- [ ] `pnpm publish` the packages that are meant to be public. Nothing is published yet.
- [ ] Tag `v0.1.0` and push the tag.

Site and log:

- [ ] Create the hosted Supabase project and apply `supabase/migrations`.
- [ ] Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `LOG_HEAD_SECRET`.
- [ ] Set the `LOG_URL` repository variable.
- [ ] Deploy `apps/web` from `main` and check the build uses the standard machine.
- [ ] Confirm preview deployments stay disabled for other branches.
- [ ] Check `/api/registry`, `/api/stats`, `/api/log/head` and a published `/r/<id>`.
- [ ] Decide where a copy of the published head lives outside the log database.

Docs and legal:

- [ ] Read the threat model with the CMA section 3A posture and get the legal review §18 of the spec calls for before remote testing.
- [ ] Confirm the Apache-2.0 notices and the ValidationRoom trademark line.
- [ ] Check the site copy rules: ordinals for dates, no "by hand" claims, no Vercel marks.
- [ ] Confirm the quickstart, spec, plugin guide and threat model are on the site. The plugin guide and threat model pages are in `apps/web/app/docs`.

## Acceptance

`SPEC.md` §13 lists the definition of done. The quality passes in the overnight run record each criterion as met, not met or not testable tonight. Two need a person and keys: the agent flow in Claude Code, and the independence run with any two vendor keys.

## After the tag

- Watch the first real GitHub Action run and the first published receipt.
- Check the daily log-head job on its first run.
- Keep the hosted footprint at the smallest tiers, with no keep-alive jobs and no preview branches.
