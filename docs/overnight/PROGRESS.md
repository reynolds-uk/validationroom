# Overnight progress

STATUS: IN PROGRESS

## Morning summary
(written in U14)

## Units
- [ ] U1 M1 review fixes
- [ ] U2 M2 discover/seed/teardown
- [ ] U3 M3 plugins + judge
- [ ] U4 M3 gate (fixtures 100% / 0)
- [ ] U5 W1 website
- [ ] U6 M5 receipts, check, action
- [ ] U7 M4 multi-vendor AI (mock provider)
- [ ] U8 M6 log, verify, registry, stats
- [ ] U9 M7 MCP server
- [ ] U10 M8 advisory plugin, SDK docs, threat model
- [ ] U11 Quality pass 1 (SPEC §13)
- [ ] U12 Quality pass 2 (fresh eyes)
- [ ] U13 Quality pass 3 (clean build)
- [ ] U14 Wrap-up and draft PR

## Unit notes
(plans, evidence, loose ends, written per unit)

### U1 M1 review fixes
Plan:
- Check the four review points against the tree; commit 4e4b88b already covers most of them.
- Fix `fixtures/README.md`, which still lists `not_tested` for `receipts-bucket` and says the flawed route uses the service-role key.
- Add a fixture test that enforces the expected outcomes (receipts-bucket rule, no `not_tested`, valid states, contract/rules match).
- Delete leftover `*.tsbuildinfo`, confirm one generate-types script and the pinned pnpm version in CI.
- Run typecheck, lint, test and build; tick the unit with evidence.

## Decisions
(choices made where the spec was silent)

## Questions for morning
