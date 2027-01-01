# validationroom.com: website design brief

## The idea

Show the real thing. The homepage opens with one request to our example app, before and after its sign-in check goes missing. A test asks the app again and compares, so the picture can't drift from what it answers. Below it is a pull request on this repository in which a sign-in check is taken out of a small example app, and with the comment our own GitHub Action left on it. Anybody can open the pull request and look. The terminal output below it was copied from a terminal.

We tried three illustrations first (an access map as a grid, a floor plan, and a made-up shop's customer list). Each had to be worked out or looked invented. So: no invented people, companies or data, no drawings of what the product does, no terminal that types by itself. If something needs showing, run it and show what came out.

## Layout

Every part of the homepage is a row. On the left, what is going on, in plain words for somebody who doesn't write code. On the right, the thing itself: code, a comment, terminal output, a list. A thin line separates rows. There are no cards, no three-column grids, no icons and no big-number statistics.

## Visual system

- **Type:** Fira Sans for text and Geist Mono for commands, routes and code (both SIL OFL). Fira Sans is kept in `apps/web/app/fonts`. Its letters are easy to tell apart, which matters more here than looking new. Headings are semibold, body text 16 to 19px. Mono is for things a person would type or a machine would print, not for labels.
- **Colour:** white and near-black, following the visitor's own light or dark setting. A person can switch, and the site remembers.
- **One strong thing on a page.** On the homepage it is the red half of that first picture: a stranger gets the notes. Everything round it stays quiet, and nothing else on the page is filled with colour.
- **The only colour is a result:** red for a rule that failed, a way in that opened or a line taken out; green for a rule that held; amber for advice. Colour never carries the meaning alone.
- **Width:** 1160px at most, left aligned, lines under about 80 characters.
- **Labels:** sentence case. No all-caps labels above headings, no strings joined with dots, no arrows on links.
- **Mark:** the word "ValidationRoom" in semibold with a tick in square brackets, `[✓]`, drawn in SVG. The header on GitHub is in `docs/brand`, for light and dark, with its letters drawn as shapes because GitHub can't load our font. The recording there and on the homepage is made by `scripts/record-demo.py` from a real run. Make it again when what the demo prints changes.
- **Motion:** none, apart from a person's own action.

## Homepage

A first visitor told us they didn't see why they would need this, and that they would forget to use it. So the page is short, and it starts with what goes wrong.

1. The headline, why it matters, and the same request answered twice: refused before the change, and given the notes after it.
2. The real pull request: the check that went, and what ValidationRoom said.
3. Setting it up once, with one command, and what the terminal prints.
4. Six questions, starting with who needs it and who doesn't.

Everything else has a page in the docs: the recording at /docs/demo, the agents, pull requests, what it tests, the real-app results and the rest of the questions. Don't add a part to the homepage without taking one away.

No one coding agent is the default. Say "your coding agent", and name one only where something is true of that one alone.

## Copy

- Follow the writing style section in `AGENTS.md`. Write plainly, with no slogans.
- Never use "secure", "safe", "certified" or "guaranteed" about an app.
- Show dates only where needed, with ordinals ("10th December 2026").

## Checking a page

In January 2027 the site was checked against [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0), a list of the signs that a screen was made by an AI. It had few of them. What it was missing was one thing on the first screen that only this product could show, which is why the picture is there. Ask the same of a new page: with the name swapped, would it still fit another product?

## Tech

Next.js App Router, Tailwind, MDX for the docs, fonts served from the site, statically generated where possible. Vercel builds production from `main` only.
