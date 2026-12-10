# M5: Signed receipts and GitHub Action

**Implements:** SPEC §8 (incl. 30-day `expires_at`), J3, §12 (forged receipts)

## Do
1. `packages/sign`: build the in-toto Statement plus the DSSE envelope. In GitHub Actions, sign with Sigstore keyless (OIDC). Locally, write `"attestation": "local-unsigned"`.
2. `validationroom check <file|id>`: verify the signature, the subject versus the current commit, and staleness or expiry.
3. `action/`: a composite action. It sets up Supabase and the app, runs `verify`, posts the report as a PR comment, fails on any `proven_fail`, and uploads the receipt artifact. Inputs: `publish` (default false), `contract`, `app-start-command`.

## Acceptance
- On a fixture repo, a PR shows the report comment, and the job fails when the isolation flaw is present.
- `check` passes on a fresh receipt. It returns stale after a new commit and expired after 30 days (with mocked time).
