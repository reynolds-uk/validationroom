# W1: validationroom.com front end (runs in parallel; low priority)

**Implements:** SPEC §17. **Follow `docs/design/website-brief.md` exactly.**

## Do
In `apps/web` (Next.js App Router, Tailwind, MDX), build these pages: `/` (home), `/docs` (MDX, starting with the quickstart), `/spec` (rendered from `SPEC.md`), `/plugins` (from the registry JSON, with static placeholder data until M6) and `/r/[id]` (receipt view, using a sample receipt until M6). Light and dark modes. Static where possible. No analytics beyond Vercel Web Analytics.

## Acceptance
- Lighthouse scores of 95+ on performance and accessibility.
- No layout shift.
- Works at 375px wide.
- Production-only Vercel deployments.
- Copy follows the AGENTS.md website rules.
