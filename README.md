# ValidationRoom

ValidationRoom checks that an app's data access rules actually work. It reads your app, writes down who should be able to see and change what, then creates test users and tries to break those rules. The result is a signed receipt tied to the commit it tested.

It's aimed at apps built with AI coding tools, where the same model often writes the code and then reviews it. ValidationRoom asks models from more than one vendor what to test, but a rule only fails if a test reproduces the failure.

Status: in development towards v0.1. The pieces are built and tested in this repository: the CLI, the MCP server, the GitHub Action, the five first-party plugins and the website. Nothing is published yet, so there is still nothing to install from npm and no hosted log. The design is in [SPEC.md](SPEC.md), and [docs/overnight/PROGRESS.md](docs/overnight/PROGRESS.md) records what is done and what is still open.

## What v0.1 covers

- Next.js apps with a Supabase backend
- Row access between users, anonymous access, storage buckets and API route auth
- A local copy of your app, on your machine or in CI. It won't test a live site.

## How it will work

```bash
npx validationroom init     # proposes rules for your app, which you confirm
npx validationroom verify   # runs the tests and writes a receipt
```

It will also run as a GitHub Action, and as an MCP server so coding agents can use it.

## Contributing

Checks are plugins. The plugin interface is in SPEC.md §9, and the work is tracked as one issue per milestone.

## Licence

Apache-2.0. Company details are on the [legal page](https://validationroom.com/legal).
