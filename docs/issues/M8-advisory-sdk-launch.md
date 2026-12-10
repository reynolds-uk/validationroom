# M8: Splinter advisory plugin, plugin SDK docs, launch

**Implements:** SPEC §9 (advisory plugin, registry), §13.7–13.8

## Do
1. `vr/splinter`: wraps Supabase's open-source splinter lints and emits `advisory` items only.
2. The plugin SDK guide, plus an example third-party plugin in a separate repo, added to the registry through a PR.
3. Docs: quickstart, the spec, the plugin guide, a threat model (including the CMA s.3A posture: loopback-only, synthetic users, no exploit payloads) and the receipt format.
4. Publish `validationroom` to npm and tag `v0.1.0`.

## Acceptance
All SPEC §13 criteria pass. Write a launch checklist in `docs/launch.md`.
