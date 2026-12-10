# M3: Probe plugins and judge. **THE GATE**

**Implements:** SPEC §6 steps 6–7, §9 (4 first-party probe plugins), §13.1

## Do
1. Implement the `ProbePlugin` interface and a runner that enforces manifest permissions.
2. Plugins:
   - `vr/supabase-isolation` (`isolation`, `role_access`): for every persona pair and operation (select, insert-as-other, update, delete), via PostgREST.
   - `vr/supabase-anon` (`private`)
   - `vr/supabase-storage` (`storage_private`): list, download and upload across personas and as anon
   - `vr/next-route-auth` (`route_auth`): each route called as anon and as each persona, including other personas' ids
3. The judge (pure functions) maps observations to `proven_fail`, `not_reproduced`, `not_tested` or `not_applicable`, with evidence references. Evidence bodies are redacted (markers kept, other values hashed).
4. CLI: `validationroom verify --contract validationroom.yaml` (no AI) writes `.validationroom/report.md` and an unsigned receipt.
5. CI job `fixtures`: runs all 8 variants and compares the results against `expected.json` (`timeout-minutes: 20`).

## Acceptance (gate; do not start M4 until this passes)
- **100% of seeded flaws are reported `proven_fail`. Zero `proven_fail` on the fixed twins.**
- Every rule has an outcome. Nothing is silently skipped.
- Runtime per variant is under 60 seconds in CI.
