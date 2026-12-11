# ValidationRoom

ValidationRoom checks that an app's data access rules actually work. It reads your app, writes down who should be able to see and change what, then creates test users and tries to break those rules. The result is a signed receipt tied to the commit it tested.

It's aimed at apps built with AI coding tools, where the same model often writes the code and then reviews it. ValidationRoom asks AI models what to test, ideally from more than one vendor, but a rule only fails if a test reproduces the failure.

Status: developer preview, version 0.1, [on npm](https://www.npmjs.com/package/validationroom). The design is in [SPEC.md](SPEC.md).

## What v0.1 covers

- Next.js apps with a Supabase backend
- Row access between users, anonymous access, storage buckets and API route auth
- A local copy of your app, on your machine or in CI. It won't test a live site.

## Quick start

From your app's folder, with local Supabase running (`supabase start`):

```bash
npx validationroom
```

That checks your setup and opens a session with slash commands: `/init`, `/verify`, `/report`, `/models`, `/connect` (add an AI key, free OpenRouter and OpenCode Zen models included), `/repos` (pick one of your GitHub repos, clone it and start its Supabase), `/cd` and `/exit`. The same commands work without the session (`npx validationroom verify`), for CI and agents.

The first command checks your setup and tells you what to do next. `init` reads the app and drafts the rules it should follow, asking you about any it isn't sure of, and writes them to `validationroom.yaml`. `verify` runs the checks and prints what got through, with a report and a receipt in `.validationroom/`. You can run the setup check on its own with `npx validationroom doctor`.

You don't have to set any Supabase URLs or keys: they are read from `supabase status`. AI keys are read from `.env.local` or `.env` in the app folder.

It also runs as a GitHub Action, and as an MCP server so coding agents can use it:

```bash
claude mcp add validationroom -- npx -y validationroom mcp
```

You need Node 22, Docker, the Supabase CLI and a key for at least one of Anthropic, OpenAI or Google. The [quickstart](https://validationroom.com/docs) has the details.

## Contributing

Checks are plugins. The plugin interface is in SPEC.md §9, and the work is tracked as one issue per milestone.

## Licence

Apache-2.0. Company details are on the [legal page](https://validationroom.com/legal).
