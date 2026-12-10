# M2: Discover, seed and teardown against local Supabase

**Implements:** SPEC §6 steps 1, 5, 10; §12 (loopback enforcement, secrets)

## Do
1. `core/discover`: introspect the local Postgres (tables, columns, FKs, RLS enabled, policies), storage buckets and policies, and auth settings. Parse Next App Router API routes and their HTTP methods. Output `app-model.json` that validates against the schema. **Read no data rows.**
2. `core/seed`: create the personas `vr_a`, `vr_b`, `vr_admin` (with claims from the contract) and `anon` via the local admin API. For each contract table, insert marker rows owned by each persona (`VR-<run>-A…`), honouring NOT NULL and FK constraints with generated values. Upload marker objects to each storage rule's bucket.
3. `core/teardown`: delete everything that was seeded. Teardown must be idempotent and must also run on failure.
4. **Loopback guard:** refuse any target whose host isn't loopback, with a clear error message. Include unit tests for the guard.
5. `ProbeContext`: pre-authenticated Supabase clients per persona, plus a scoped HTTP client to the app's base URL. Plugins never see keys.

## Acceptance
- On every fixture variant: discover → seed → teardown leaves the database row counts exactly as before.
- `app-model.json` is identical between the flawed and fixed twins except for the changed policies and routes.
- The loopback guard rejects `https://xyz.supabase.co` and `https://example.vercel.app`.

## Out of scope
Probes, judging, AI.
