# validationroom

Find out when your AI leaves your data open to strangers.

AI coding tools can take out a sign-in check while they change something else. The app still looks right to you, because you're signed in. ValidationRoom asks your running app for its data the way a stranger would, and shows what answers. You say what is meant to be open. After that, when a change opens something else, you and your coding agent find out before it ships. It is free, runs on your own machine and never contacts your live site.

See it work first, on a small app of ours. It takes a few seconds and needs no app, account or AI key:

```bash
npx validationroom demo
```

Then on your own, in your app's folder:

```bash
npx validationroom setup
```

It shows what a stranger can get now, and you tick what is meant to be open. Then it asks which coding agent you use and turns the check on there, so you don't have to remember to run it. To look without setting anything up, use `npx validationroom map`.

It works with Next.js, React Router, SvelteKit, Nuxt, Astro, TanStack Start, NestJS, Express, Fastify and Hono, and needs no rules, AI key or account. Your answers are saved in `validationroom.map.json`, which you commit. On a Supabase app, run `npx validationroom start` first and it also finds out who can read, add, change and delete in each table.

## With your coding agent

It works with any agent that can run a command, such as Cursor, Codex, GitHub Copilot, Gemini CLI, Windsurf, OpenCode or Claude Code. In Claude Code, Cursor and Codex the check runs by itself after a change that matters. Other agents are told, in `AGENTS.md`, to run this after changing routes, sign-in or access rules:

```bash
npx -y validationroom map --check
```

It exits with 1 when something is open that nobody agreed to, and says how to close it. There is an MCP server too, `npx -y validationroom mcp`. [Setup for each agent](https://validationroom.com/docs/agents).

## On each pull request

The GitHub Action, `reynolds-uk/validationroom/action@v0`, comments with what opened up and fails the check until somebody closes it or agrees to it.

## Test one user against another

`npx validationroom` opens a session. Type `/init` to draft rules and agree to them, then `/verify` to test them. Two test users sign in and one tries to read, change and delete what the other made. It works on Supabase apps and on apps with their own sign-in, Better Auth included. An AI key is optional, and real requests decide every result.

You need Node 22 or later. To test a Supabase app's database you also need Docker and the Supabase CLI. Installed with `npm install -g validationroom`, the command is also `vr`.

[Docs](https://validationroom.com/docs) · [How it sits beside other tools](https://validationroom.com/docs/compare) · [Source](https://github.com/reynolds-uk/validationroom)

A clean result means the requests it tried didn't get through, not that the app has no other problems. Apache-2.0.
