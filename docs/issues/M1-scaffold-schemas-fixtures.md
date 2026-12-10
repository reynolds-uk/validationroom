# M1: Monorepo scaffold, spec schemas and fixture suite

**Implements:** SPEC §7, §8, §9 (types only), §11 (structure), §13.1 (fixtures)

## Do
1. Create the pnpm monorepo exactly as in SPEC §11, with empty but buildable packages (`core`, `ai`, `cli`, `mcp`, `sign`), plus `plugins/`, `action/`, `fixtures/` and `apps/web` (Next.js placeholder).
2. In `spec/`, write JSON Schemas for: contract (`validationroom.yaml`), app-model, receipt (the in-toto predicate) and plugin manifest. Generate TS types into `packages/core`.
3. Build the **fixture suite**: one base app, `fixtures/expenses` (Next.js App Router + local Supabase, with tables `profiles` and `expenses`, a `receipts` storage bucket and API routes `/api/expenses`). Add 4 flaw variants, each with a **flawed** and a **fixed** twin, applied as migration and route overlays:
   - `isolation-broken`: the RLS select policy on `expenses` is `using (true)`
   - `anon-read`: `profiles` is readable by `anon`
   - `storage-open`: `receipts` is a public bucket, or its policy lacks the owner check
   - `route-unauth`: `GET /api/expenses/[id]` has no auth check
4. Give each variant a hand-written `validationroom.yaml` and an `expected.json` listing the expected outcome per rule.
5. CI: lint, typecheck and unit tests on PRs (`timeout-minutes: 10`, cancel-in-progress concurrency).

## Acceptance
- `pnpm i && pnpm build && pnpm test` passes in CI.
- The schemas validate all 8 fixture contracts. An invalid sample is rejected.
- `supabase start` + `pnpm --filter fixtures/expenses dev VARIANT=<name>` runs each variant locally (document how in `fixtures/README.md`).

## Out of scope
Any probing, any AI, any signing.
