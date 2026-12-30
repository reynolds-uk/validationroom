# validationroom.com: website design brief

## The idea

Show the real thing. The homepage opens with a pull request on this repository in which a sign-in check is taken out of a small example app, and with the comment our own GitHub Action left on it. Anybody can open the pull request and look. The terminal output further down was copied from a terminal.

We tried three illustrations first (an access map as a grid, a floor plan, and a made-up shop's customer list). Each had to be worked out or looked invented. So: no invented people, companies or data, no drawings of what the product does, no terminal that types by itself. If something needs showing, run it and show what came out.

## Layout

Every part of the homepage is a row. On the left, what is going on, in plain words for somebody who doesn't write code. On the right, the thing itself: code, a comment, terminal output, a list. A thin line separates rows. There are no cards, no three-column grids, no icons and no big-number statistics.

## Visual system

- **Type:** Fira Sans for text and Geist Mono for commands, routes and code (both SIL OFL). Fira Sans is kept in `apps/web/app/fonts`. Its letters are easy to tell apart, which matters more here than looking new. Headings are semibold, body text 16 to 19px. Mono is for things a person would type or a machine would print, not for labels.
- **Colour:** white and near-black, following the visitor's own light or dark setting. A person can switch, and the site remembers.
- **The only colour is a result:** red for a rule that failed, a way in that opened or a line taken out; green for a rule that held; amber for advice. Colour never carries the meaning alone.
- **Width:** 1160px at most, left aligned, lines under about 80 characters.
- **Labels:** sentence case. No all-caps labels above headings, no strings joined with dots, no arrows on links.
- **Mark:** the word "ValidationRoom" in semibold with a tick in square brackets, `[✓]`, drawn in SVG. The header on GitHub is in `docs/brand`, for light and dark, with its letters drawn as shapes because GitHub can't load our font. The recording there and on the homepage is made by `scripts/record-demo.py` from a real run. Make it again when what the demo prints changes.
- **Motion:** none, apart from a person's own action.

## Homepage

1. The headline, what it does and the one command.
2. The real pull request: the check that went, and what ValidationRoom said.
3. A recording of `npx validationroom demo`, which plays when somebody presses play.
4. Running it on your own app, with what it prints.
5. Having a coding agent check, for any agent, and checking each pull request.
6. What it looks at and what it doesn't, in one list.
7. What came of trying it on real apps: one thin bar and three numbers.
8. Six questions, answered in the open.

No one coding agent is the default. Say "your coding agent", and name one only where something is true of that one alone.

## Copy

- Follow the writing style section in `AGENTS.md`. Write plainly, with no slogans.
- Never use "secure", "safe", "certified" or "guaranteed" about an app.
- Show dates only where needed, with ordinals ("10th December 2026").

## Tech

Next.js App Router, Tailwind, MDX for the docs, fonts served from the site, statically generated where possible. Vercel builds production from `main` only.
