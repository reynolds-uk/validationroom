# Instructions for coding agents (Copilot, Claude Code, others)

**SPEC.md is the source of truth.** If a task conflicts with SPEC.md, stop and say so. Never change scope silently.

## How to work
- The work queue is `docs/next/PLAN.md`. Take the first unit not ticked, build only that, with tests, and don't start the next until CI (build-test and the fixture gate) is green. Then tick it.
- `scripts/agent-loop.sh` runs this unattended with OpenCode, one unit per session.
- Keep docs in step with the code in the same commit: README, the docs section (`apps/web/app/docs/`, whose sidebar is `apps/web/lib/docs-nav.ts`; the pages for checks, MCP, the Action, Vercel and the receipt format render `docs/*.md` and `action/README.md` directly), SPEC.md, the homepage's "Where it is" list and the questions in `apps/web/lib/site.ts` (they also feed `/llms.txt`). When something on ROADMAP.md ships, take it off the roadmap in the same commit.
- If something is ambiguous, choose the simplest option that matches SPEC.md §3 (principles), and say so in the commit message.

## Non-negotiables (SPEC §3)
1. **Models suggest, evidence decides.** No model output may ever set a rule outcome. Only `judge()` functions (pure, deterministic) do.
2. **Local-only for active probes.** The runner must refuse any Supabase or app URL that isn't loopback (127.0.0.1, ::1, localhost). Add a test for this. The only remote contact allowed is passive TLS handshakes (the `tls` rule and `pqc`), to hosts the contract names or the user types, and from the website only to public addresses (SPEC §3.5).
3. **Synthetic data only.** Never read pre-existing rows. Probes only act on rows created by the seed step (marker `VR-<run>-…`).
4. **No secrets anywhere** in receipts, reports, logs, fixtures or model prompts. The service-role key is used only in seeding and is never passed to plugins or models.
5. **No "secure", "safe" or "certified" wording** in any output.

## Stack and conventions
- TypeScript (strict), Node 22+, pnpm workspaces, Vitest, ESLint + Prettier.
- No new npm dependencies without the owner's say-so: the lockfile is frozen in CI.
- Packages are ESM. Public types live in `packages/core`.
- A probe or advisory plugin has its own `version`, which receipts record. Raise it in the plugin and in `apps/web/lib/registry.ts` whenever what the plugin tests or how it judges changes.
- JSON Schemas in `spec/` are canonical. Generate TS types from them; don't hand-write duplicates.
- Model access only through `packages/ai` (Vercel AI SDK + AI Gateway, bring your own keys). Default to the cheapest model per vendor. Use prompt caching. Log the token cost of every run to `.validationroom/cost.json`.

## Cost rules (the owner's standing requirements)
- GitHub Actions: always set `timeout-minutes`, and use `concurrency` with `cancel-in-progress: true`. No scheduled workflows except the single daily log-head job (M6).
- Vercel (`apps/web`): production builds from `main` only. Disable deployments for other branches in `vercel.json` (`git.deploymentEnabled`). No preview deployments for agent branches. Standard build machine.
- Supabase (hosted log, M6): smallest compute, no keep-alive crons, no preview branches.
- Before adding anything that loops or calls a paid API, estimate runs/day × cost/run in the PR description.

## Writing style (all docs, READMEs, PR text, UI copy)
Write like a person explaining their own project to another developer: plain British English, short sentences, and say what the thing does.

Avoid:
- taglines and slogans
- bold-lead bullet lists
- lists of three for rhythm
- "it's not X, it's Y" constructions
- dramatic dashes
- rhetorical questions
- words like seamless, robust, powerful, leverage, unlock, empower, elevate, delve and game-changer

Prefer prose to bullets unless the reader is scanning. Don't overclaim. If something isn't built yet, say so.

## Website copy rules (`apps/web`)
- Show dates only where needed, written with ordinals ("10th December 2026", "the 5th"), never "10 December".
- Never claim anything was checked "by hand".
- Never use Vercel's logo, triangle mark or copied wording. The look is inspired by Vercel, but the brand is ValidationRoom's own.
