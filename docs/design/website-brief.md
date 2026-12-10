# validationroom.com: website design brief

## Feel
Simple, clean and engineered. It should feel at home next to Vercel's own site: monochrome, typographic, quiet confidence, code front and centre. **It is inspired by Vercel but is not a copy.** No Vercel logo, triangle mark, product names used as our own, copied wording or copied page layouts. ValidationRoom has its own identity.

## Visual system
- **Type:** Geist Sans for text and Geist Mono for code and data (both open-source, SIL OFL, via the `geist` npm package). The headline is large and tight (letter-spacing about -0.04em), with a calm body size (16px).
- **Colour:** pure monochrome. Dark mode by default (`#000` background, `#ededed` text), plus a light mode (`#fff` / `#171717`). Hairline borders at 1px (`#1f1f1f` dark, `#eaeaea` light). Grey ramp for secondary text.
- **The only colour on the site is outcome colour,** used sparingly in receipts and examples:
  - `proven_fail` red (`#e5484d`)
  - `not_reproduced` green (`#46a758`)
  - `advisory` amber (`#ffb224`)
  - `not_tested` grey
  - `not_applicable` grey outline
- **Texture:** a faint 1px grid behind the hero only. No gradients, no illustrations, no stock imagery.
- **Layout:** max width 1080px, generous whitespace, sections separated by hairlines. Use a 12-column grid. Cards are flat, with a 1px border and 8px radius.
- **Mark:** a wordmark "ValidationRoom" in Geist Sans semibold, plus a simple monogram: a square bracket pair around a tick, `[✓]`, drawn in SVG. Use it as the favicon.
- **Motion:** almost none. A copy-button tick and 150ms fades only.

## Home page (top to bottom)
1. **Nav:** the wordmark on the left. Docs · Spec · Plugins · GitHub on the right. A theme toggle.
2. **Hero:**
   - Headline: **"Verify what your AI built."**
   - Subhead: "Independent checks that your app does what you meant, and nothing you didn't. Open source. Signed receipts anyone can verify."
   - A tabbed code block with a copy button: **CLI** (`npx validationroom init` / `npx validationroom verify`) · **Claude Code** (`claude mcp add validationroom -- npx -y validationroom mcp`) · **GitHub Action** (the YAML snippet).
   - Buttons: "Read the docs" (filled white) and "Star on GitHub" (outline).
3. **"Models suggest. Evidence decides."** Three columns:
   - *Intent*: rules drafted by AI, confirmed by you
   - *Independence*: at least one model from a vendor that didn't build your app
   - *Evidence*: nothing fails unless a probe reproduced it
4. **How it works:** a 4-step horizontal sequence in mono: `discover → confirm rules → probe with test users → signed receipt`.
5. **A real-looking receipt:** a rendered sample (the same component as `/r/[id]`). It shows outcome pills, the models with their vendors, the commit, and "Valid while unchanged · expires in 30 days". The sample data must be visibly labelled "Example".
6. **Build a check:** a short plugin code snippet with a link to the plugin guide. The message is that the rail is open.
7. **Footer:** "Open source · Apache-2.0", GitHub, Spec, Docs, "© GIE Capital Ltd".

## Receipt page `/r/[id]`
- Header: app repo, commit (mono, short hash), date, and a status line ("Valid", "Stale: newer commit exists" or "Expired").
- A summary bar of outcome counts.
- A table of rules: the plain-English rule, the outcome pill and a short detail.
- An "Independence" panel listing each model, its vendor and its role, plus the cross-vendor flag.
- A "Verify yourself" box with the `npx validationroom check <id>` command.
- A fixed scope and limitations note at the bottom (the wording comes from the solicitor before v0.3. Until then: "Records specified automated tests of the identified commit on the stated date. Not a certification. Changes after testing may invalidate results.").

## Copy rules
- Never use "secure", "safe", "certified" or "guaranteed" about an app.
- Show dates only where needed, with ordinals ("10th December 2026").
- Never claim anything was checked "by hand".
- Short sentences, written for developers. No marketing adjectives.

## Tech
Next.js App Router, Tailwind, MDX for the docs, `geist` fonts, statically generated where possible. Vercel production deployments from `main` only.
