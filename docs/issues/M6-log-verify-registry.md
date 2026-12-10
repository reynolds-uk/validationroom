# M6: Public receipt log, verify API and registry (apps/web backend)

**Implements:** SPEC §11 (hosted footprint), §12, §14

## Do
1. Supabase (GIE Capital org, smallest compute): an append-only `receipts` table (`id`, subject fields, receipt JSON, `prev_hash`, `entry_hash`, `created_at`). RLS denies update and delete. Inserts go only through the API.
2. `POST /api/log`: accepts only Sigstore-signed receipts whose OIDC identity matches `subject.repo`. Rate-limited per repo and per IP.
3. `GET /api/verify?id=`: signature, inclusion and staleness. `GET /r/[id]` renders the human view (design per W1).
4. `GET /api/registry`: serves the registry JSON (first-party plugins).
5. A daily job (the only scheduled job) publishes the log head hash.
6. `GET /api/stats`: the public traction metrics from SPEC §14.
7. Action `publish: true` posts to the log.

## Acceptance
- A forged or unsigned receipt is rejected, and so is an identity mismatch.
- Tampering with a stored row is detectable through the hash chain (test).
- `vercel.json` sets production-only deployments.
