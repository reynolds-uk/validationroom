<h1>
  <a href="https://validationroom.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/brand/header-dark.svg">
      <img src="docs/brand/header-light.svg" alt="ValidationRoom: see who can reach what in your app, each time your AI changes it." width="100%">
    </picture>
  </a>
</h1>

[![npm](https://img.shields.io/npm/v/validationroom?label=npm&color=171717)](https://www.npmjs.com/package/validationroom) [![ValidationRoom](https://validationroom.com/p/reynolds-uk/validationroom/badge.svg)](https://validationroom.com/p/reynolds-uk/validationroom) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/reynolds-uk/validationroom/badge)](https://scorecard.dev/viewer/?uri=github.com/reynolds-uk/validationroom) [![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18053/badge)](https://www.bestpractices.dev/projects/18053)

ValidationRoom asks your running app the way a stranger would and shows what answers. You say what is meant to be open. After that, when a change opens something else, you and your coding agent find out before it ships.

[Quick start](https://validationroom.com/docs) | [What it tests](https://validationroom.com/plugins) | [How it did on real apps](https://validationroom.com/accuracy) | [What it can and can't touch](https://validationroom.com/trust)

## What it catches

Four lines come out of a small notes app. They were what stopped a stranger reading the notes:

```diff
  if (req.method === "GET" && url.pathname === "/api/notes") {
-   // The check this example is about: notes are for a signed-in user.
-   if (!signedIn && !open) {
-     return send(res, 401, { error: "sign in first" });
-   }
    return send(res, 200, [{ id: 1, text: "a made-up note" }]);
  }
```

Nothing looks different when you use the app, because you're signed in. ValidationRoom asks for the notes without signing in, gets them, and comments on the pull request:

> **ValidationRoom, examples/release-gate: 1 way in opened up, 1 rule broke**
>
> - `GET /api/notes` now answers a stranger with 1 item: id, text. It was closed before.
>
> Close it. If it's meant to be open, run `npx validationroom map`, tick it and commit `validationroom.map.json`.

You can read the change and the whole comment in [pull request 48](https://github.com/reynolds-uk/validationroom/pull/48), which we keep open as an example.

## Try it

Start your app, then in its folder:

```bash
npx validationroom map
```

It works with Next.js, React Router, SvelteKit, Nuxt, Astro, TanStack Start, NestJS, Express, Fastify and Hono, and needs no rules, AI key or account. It is free, runs on your own machine and never contacts your live site. Your answers are saved in `validationroom.map.json`, which you commit. On a Supabase app, run `npx validationroom start` first and it covers your tables too. [More about the map](https://validationroom.com/docs/map).

You need Node 22 or later. To test a Supabase app's database you also need Docker and the Supabase CLI.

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

## How we check it

A model never decides a result. A failure needs a real request that got through, or a secret key found in the code.

We ran it on [26 public apps](https://validationroom.com/accuracy) that aren't ours, with rules drafted from each app's database:

| Apps that ran | Rules | Held | Failed | Couldn't be tested |
| --- | --- | --- | --- | --- |
| 23 of 26 | 403 | 319 | 64 | 20 |

The apps' owners haven't confirmed the failures, so we don't claim a false-alarm rate, and we name no app.

Sample apps with planted flaws run on every push, to see that it finds what it should and nothing more. It also runs [on this repository](https://validationroom.com/p/reynolds-uk/validationroom). Releases are published from CI with [signed provenance](docs/release.md). [SECURITY.md](SECURITY.md) says how to report a problem.

## Status

Developer preview, version 0.24. It is new, and we would like to hear where it trips you up: [open an issue](https://github.com/reynolds-uk/validationroom/issues/new/choose).

## More

[Docs](https://validationroom.com/docs) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Design](SPEC.md) · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Architecture](docs/architecture.md) · [Assurance case](docs/assurance-case.md) · [Example app with a planted flaw](https://github.com/reynolds-uk/validationroom-example)

Apache-2.0. Company details are on the [legal page](https://validationroom.com/legal).
