# validationroom.com: website design brief

## The idea

The site has one thing to show: who can reach what, and what opened up. The homepage opens with that, drawn as a floor plan. Each request is a line that runs up to a wall. A closed route stops at the wall, an open one goes through a gap, and a route that a change opened goes through in red. A person can switch between the saved map and the app after a change, and see the wall open.

That drawing is the one bold element. Everything round it is plain text, set large enough to read, on black or white. It is inspired by Vercel and isn't a copy: no Vercel logo, triangle mark, copied wording or copied layouts.

## Visual system

- **Type:** Geist Sans for text and Geist Mono for commands, routes and code (both SIL OFL, from the `geist` package). Headings are semibold and tight, body text 15 to 18px. Mono is for things a person would type or a machine would print, not for labels.
- **Colour:** black, white and greys. Dark by default (`#000`, `#ededed`), with a light theme (`#fff`, `#171717`).
- **The only colour is a result:** red (`#e5484d`) for a rule that failed or a way in that opened, green (`#46a758`) for one that held, amber (`#ffb224`) for advice. Colour never carries the meaning alone; the words say it too.
- **Layout:** 1160px at most, left aligned, lines under about 80 characters. Sections are set apart by space. A rule or a border is used where it separates things that differ, not round everything. Cards are for things that stand alone, such as a receipt.
- **Labels:** sentence case. No all-caps labels above headings, no strings joined with dots, no arrows on links.
- **Mark:** the word "ValidationRoom" in Geist Sans semibold with a tick in square brackets, `[✓]`, drawn in SVG.
- **Motion:** only where it answers a person or shows a change: the wall opening, the terminal example playing once it is on screen. Both respect the reduced motion setting.

## Homepage

1. The headline, what it does, the one command, and the floor plan.
2. Why this goes wrong.
3. How it works: three steps, each playing its own terminal example.
4. What it found on real apps: one thin bar with a key, as GitHub shows the languages in a repository. No grids of squares and no big-number cards.
5. Ways to start: terminal, any coding agent, pull requests, with the commands to copy.

No one coding agent is the default. Say "your coding agent", and name one only where something is true of that one alone.
6. What it checks, where it is and what it can't do yet, and questions.

Anything made up is labelled as an example.

## Copy

- Follow the writing style section in `AGENTS.md`. Write plainly, with no slogans.
- Never use "secure", "safe", "certified" or "guaranteed" about an app.
- Show dates only where needed, with ordinals ("10th December 2026").

## Tech

Next.js App Router, Tailwind, MDX for the docs, `geist` fonts, statically generated where possible. Vercel builds production from `main` only.
