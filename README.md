# ValidationRoom

[![ValidationRoom](https://validationroom.com/p/reynolds-uk/validationroom/badge.svg)](https://validationroom.com/p/reynolds-uk/validationroom) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/reynolds-uk/validationroom/badge)](https://scorecard.dev/viewer/?uri=github.com/reynolds-uk/validationroom) [![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18053/badge)](https://www.bestpractices.dev/projects/18053)

See who can reach what in your app, each time your AI changes it.

ValidationRoom asks your running app the way a stranger would and shows what answers. You say what is meant to be open. After that, when a change opens something else, you and your coding agent find out before it ships. It is free, runs on your own machine and never contacts your live site.

```bash
npx validationroom map
```

```text
Who can reach what: shop

  ✗ Opened up since the last map (1)
    GET /api/invoices   answered with 12 items: email, total, id. It was closed before

  ✓ Closed (9)  GET /api/orders, GET /api/orders/*, GET /account and 6 more
  ✓ Open on purpose (2)  GET /api/health, GET /api/plans
```

It works with Next.js, React Router, SvelteKit, Nuxt, Astro, TanStack Start, NestJS, Express, Fastify and Hono, and needs no rules, AI key or account. Your answers are saved in `validationroom.map.json`, which you commit. On a Supabase app, run `npx validationroom start` first and it covers your tables too. [More about the map](https://validationroom.com/docs/map).

Status: developer preview, version 0.24, [on npm](https://www.npmjs.com/package/validationroom).

## With your coding agent

It works with any agent that can run a command, such as Cursor, Codex, GitHub Copilot, Gemini CLI, Windsurf, OpenCode or Claude Code. Add this to `AGENTS.md`, or the file your agent reads:

```text
After changing routes, sign-in or access rules, with the app running, run
npx -y validationroom map --check
If it exits with 1, something is open that nobody agreed to. Close it, or tell me
which route it is and why it's open. Don't edit validationroom.map.json.
```

Agents that support MCP can use the server too: `npx -y validationroom mcp`. In Claude Code [a plugin](https://validationroom.com/docs/claude-code) runs the check by itself after each change. For Cursor and Codex, `npx validationroom hooks cursor` or `hooks codex` does the same. [Setup for each agent](https://validationroom.com/docs/agents).

## On each pull request

```yaml
- uses: reynolds-uk/validationroom/action@v0
  with:
    install-command: npm ci
    app-start-command: npm run dev
```

The [GitHub Action](action/README.md) comments with what opened up, and its check goes red until somebody closes it or agrees to it. [GitHub can stop the merge, and Vercel can hold back the release](docs/vercel.md).

## Test one user against another

The map mostly asks as a stranger. Rules test what a signed-in user can do to someone else's data.

```bash
npx validationroom
```

Type `/init` to draft the rules and agree to them, then `/verify` to test them. Two test users sign in and one tries to reach what the other made. This works on [Supabase apps](https://validationroom.com/docs/supabase), where it also tests your tables, files and columns such as `role` or `plan`, and one team or company against another, and on [apps with their own sign-in](https://validationroom.com/docs/own-sign-in), Better Auth included. An AI key is optional and only helps to draft rules. Real requests decide every result.

## What it doesn't do

- It tests a copy of your app, never your live site.
- It looks at who can reach what. It doesn't look for other kinds of fault, such as code injection or out-of-date packages. [How it sits beside other tools](https://validationroom.com/docs/compare).
- It can miss routes on servers where they are found by reading the code, such as Express.
- A clean result means the requests it tried didn't get through. It doesn't mean the app has no other problems.

You need Node 22 or later. To test a Supabase app's database you also need Docker and the Supabase CLI.

## How we check it

Sample apps with planted flaws run on every push, to see that it finds what it should and nothing more. It also runs [on this repository](https://validationroom.com/p/reynolds-uk/validationroom), and we ran it on [25 public apps](https://validationroom.com/accuracy) built with Lovable. [SECURITY.md](SECURITY.md) says how to report a problem.

## More

[Docs](https://validationroom.com/docs) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Design](SPEC.md) · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Architecture](docs/architecture.md) · [Assurance case](docs/assurance-case.md) · [Example app with a planted flaw](https://github.com/reynolds-uk/validationroom-example)

Apache-2.0. Company details are on the [legal page](https://validationroom.com/legal).
