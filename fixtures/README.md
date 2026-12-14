# Fixture suite

This directory contains a test app — a minimal expenses portal built on Next.js and Supabase — used to verify that ValidationRoom correctly identifies access control flaws and clears them once fixed.

## Structure

```
fixtures/expenses/
├── base/           shared SQL migrations, storage setup, and app code
├── variants/       six scenarios, each with a flawed and a fixed version
└── README.md       the fixture suite's notes, one level up in fixtures/
```

The base layer defines the schema (`00001_schema.sql`), RLS policies (`00002_rls.sql`), storage buckets (`00001_buckets.sql`), and two auth-gated API routes (`POST /api/expenses`, `GET /api/expenses/[id]`).

Each variant overrides one part of the base to introduce or remove a specific flaw.

## Variants

| Variant            | Flaw                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `isolation-broken` | The `expenses` select policy uses `true` instead of `user_id = auth.uid()`, so any authenticated user can read anyone's expenses.     |
| `anon-read`        | A policy allows the `anon` role to select all profiles, so unauthenticated requests can read profile data.                            |
| `storage-open`     | The `receipts` bucket is set to public, so any request can download receipt files.                                                    |
| `route-unauth`     | `GET /api/expenses/[id]` skips the auth check and uses the anon key, so it answers unauthenticated requests instead of returning 401. |
| `route-idor`       | `GET /api/expenses/[id]` checks the caller is signed in, then reads with the service-role key and no owner filter, so any signed-in user can read anyone's expense by id. |
| `self-promotion`   | Signed-in users get table-wide UPDATE on `profiles` again (the Supabase default), so a user can set their own `role` to `admin`. Isolation still holds, because it is their own row. |

Each variant directory contains:

- `flawed/` — the broken state, with an `override.sql` or `app/` override, a `validationroom.yaml`, and `expected.json` showing the expected rule outcomes.
- `fixed/` — the repaired state, with the same `validationroom.yaml` and an `expected.json` where the previously failing rule is `not_reproduced`.

## Running a variant locally

You need a local Supabase instance running (`supabase start`) and a local Next.js dev server.

1. Apply the base migrations:

```bash
psql "$DATABASE_URL" -f fixtures/expenses/base/migrations/00001_schema.sql
psql "$DATABASE_URL" -f fixtures/expenses/base/migrations/00002_rls.sql
psql "$DATABASE_URL" -f fixtures/expenses/base/storage/00001_buckets.sql
```

2. For a flawed variant, also apply its override:

```bash
psql "$DATABASE_URL" -f fixtures/expenses/variants/isolation-broken/flawed/migrations/override.sql
```

3. Start the app from `fixtures/expenses/base/app/`:

```bash
cd fixtures/expenses/base/app
pnpm dev
```

4. Run the validator against the variant's contract:

```bash
npx validationroom verify --contract fixtures/expenses/variants/isolation-broken/flawed/validationroom.yaml
```

Compare the output against the variant's `expected.json`.

## Checking the pipeline

With local Supabase running, `VR_INTEGRATION=1 pnpm test:integration` from the repo root discovers, seeds and tears down each of the twelve fixture apps. It checks that the row counts in `profiles`, `expenses`, `storage.objects` and `auth.users` return to where they started, and that the flawed and fixed twins produce the same app model apart from policy detail.

`pnpm fixtures` runs the whole no-AI pipeline against all twelve fixture apps (six variants, each flawed and fixed): it resets the database, applies the variant, starts the fixture app on a free port, and compares every rule outcome with that variant's `expected.json`. The gate passes only when every seeded flaw is `proven_fail`, no fixed twin reports `proven_fail`, and each variant finishes in under 60 seconds.

Both checks drop and recreate the fixture tables in the local database, so point them only at a throwaway instance.

## Expected outcomes summary

| Variant                   | expenses-owner-only | profiles-private | receipts-bucket  | api-requires-login |
| ------------------------- | ------------------- | ---------------- | ---------------- | ------------------ |
| isolation-broken / flawed | `proven_fail`       | `not_reproduced` | `not_reproduced` | `not_reproduced`   |
| isolation-broken / fixed  | `not_reproduced`    | `not_reproduced` | `not_reproduced` | `not_reproduced`   |
| anon-read / flawed        | `not_reproduced`    | `proven_fail`    | `not_reproduced` | `not_reproduced`   |
| anon-read / fixed         | `not_reproduced`    | `not_reproduced` | `not_reproduced` | `not_reproduced`   |
| storage-open / flawed     | `not_reproduced`    | `not_reproduced` | `proven_fail`    | `not_reproduced`   |
| storage-open / fixed      | `not_reproduced`    | `not_reproduced` | `not_reproduced` | `not_reproduced`   |
| route-unauth / flawed     | `not_reproduced`    | `not_reproduced` | `not_reproduced` | `proven_fail`      |
| route-unauth / fixed      | `not_reproduced`    | `not_reproduced` | `not_reproduced` | `not_reproduced`   |

`not_reproduced` on `receipts-bucket` for the non-storage variants is expected: the storage probe confirms the bucket is private, and only `storage-open` changes that.

## The TanStack Start app

`tanstack/app` is a small TanStack Start app with three server functions and made-up notes. `tanstack.test.ts` starts it on its dev server and runs a check against each function: `openNotes` answers anyone (`proven_fail`), `guardedNotes` refuses with a 401 (`not_reproduced`), and `saveNote` throws when it has no input (`not_tested`). It needs no database.
