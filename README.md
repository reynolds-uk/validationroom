# ValidationRoom

**Independent verification for AI-built apps.**

Your AI built it. ValidationRoom checks, independently, whether it does what you meant and nothing you didn't. Then it gives you a signed receipt anyone can verify.

- **Intent, not patterns.** Rules come from what *your* app is supposed to do, drafted by AI and confirmed by you in plain English.
- **Models suggest, evidence decides.** AI from several vendors proposes what to test. Deterministic probes prove it. Nothing is ever marked failed unless it was reproduced.
- **No vendor marks its own homework.** Every run involves a model from a vendor other than the one that built the app, and the receipt names every model used.
- **Honest receipts.** Each rule is `proven_fail`, `not_reproduced`, `advisory`, `not_tested` or `not_applicable`. The receipt is bound to the exact commit and expires when anything changes.
- **Open rail.** Apache-2.0. Add your own checks with the plugin SDK.

> Status: **v0.1 in development.** See [SPEC.md](SPEC.md).

## Quick start (target for v0.1)

```bash
npx validationroom init      # drafts your rules; you confirm them
npx validationroom verify    # tests your local app; writes a receipt
```

With Claude Code:
```bash
claude mcp add validationroom -- npx -y validationroom mcp
```

v0.1 supports **Next.js + Supabase**, tested **locally only** (your machine or CI) with synthetic data.

## Licence
Apache-2.0. "ValidationRoom" is a trademark of GIE Capital Ltd.
