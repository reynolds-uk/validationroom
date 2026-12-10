# M4: Multi-vendor rules, hypotheses and explanations

**Implements:** SPEC §6 steps 2–4 and 8, §10 (independence)

## Do
1. `packages/ai`: a Vercel AI SDK + AI Gateway wrapper. Bring-your-own-keys via env vars (`AI_GATEWAY_API_KEY` or per-vendor keys). Role assignment: `rules`, `hypotheses`, `explain`. Cheapest model per vendor by default, prompt caching, and a cost log.
2. **Rules:** each vendor model receives `app-model.json` only (no rows, no secrets) and returns candidate rules in the contract schema (structured output). Merge them: rules everyone agrees on are proposed together, and conflicts become plain-English questions.
3. `validationroom init`: discover → propose → ask the questions in the terminal → write `validationroom.yaml`. Re-runs only ask about new tables and routes (cache keyed on the app-model hash).
4. **Hypotheses:** models propose extra `ProbeCase` parameters. Validate them against plugin `plan()` inputs and drop anything that doesn't map. Results are merged across vendors.
5. **Explain:** one cheap model writes `report.md` text and one fix prompt per `proven_fail`, given the judged results only.
6. **Independence:** detect the builder vendor (commit trailers, agent files, or the contract's `builder:` field), enforce ≥2 vendors, and set `cross_vendor`.
7. **Advisory:** model concerns that can't be mapped to probes go in as `advisory` items, and only when raised by ≥2 vendors.

## Acceptance
- `init` on each flawed fixture produces a contract that, once the questions are answered with the fixture's intent, yields the same M3 results (100% / 0).
- It works with any 2 of Anthropic, OpenAI and Google.
- A cached re-verify makes at most 1 model call. Model cost per run is logged, with a target under $0.10.
- A test proves that no model output can change a `judge()` outcome.
