# Architecture

How ValidationRoom is put together. [SPEC.md](../SPEC.md) says what it must do and why; this page says where each part lives.

## The packages

The repository is a pnpm workspace of TypeScript packages.

| Package | What it does |
| --- | --- |
| `packages/core` | The engine. `discover` reads the app's schema, policies, storage and routes from the local database and the app's files. `seed` creates test users and marked test rows, and removes them afterwards. `context.ts` gives plugins HTTP clients for each test user, and `loopback.ts` refuses any address that isn't this machine. `plugin` runs probe plugins and the built-in checks: YAML checks, journeys, `tls` and `client_secrets` (secret keys in the code or the browser bundle, read from the app's files). `rebuild` applies the app's migrations to the local database for `validationroom start`, working round the ones that don't replay. `verify` runs a whole contract and builds the report and receipt. `tls.ts` is the passive TLS inspection used by the `tls` rule and the encryption check. |
| `plugins/*` | Probe plugins: `supabase-isolation` (users reading or changing each other's rows, and protected columns), `supabase-anon` (what signed-out visitors can reach), `supabase-storage` (private buckets), `next-route-auth` (API routes in Next.js and TanStack Start apps: sign-in, one user's record handed to another, webhook signatures, pages that show private text, and one signed-in user reaching a record another made) and `splinter` (Supabase's linter, as advisory notes only). |
| `packages/ai` | Everything that talks to an AI model: drafting rules for `init` (or drafting them from the schema alone), proposing extra test cases, and writing the plain-English summary. Every prompt passes `prompt-guard.ts` before it is sent. Nothing here can set a result. |
| `packages/sign` | Builds the in-toto statement for a receipt, signs it with Sigstore keyless in CI, and checks signed receipts. |
| `packages/cli` | The `validationroom` command: `map`, `demo`, the interactive shell, `doctor`, `start`, `init`, `verify`, `check`, `export`, `publish`, `passport`, `prompts`, `repos`, `use-local`, `pqc`, and `comment`, which writes the GitHub Action's pull request comment. |
| `packages/mcp` | The MCP server that lets coding agents drive the same commands. |
| `action/` | The GitHub Action. It compares the app with its access map, tests the rules, comments on the pull request, and signs and publishes the receipt. |
| `claude-plugin/` | The Claude Code plugin: a script that runs the map after a change that matters, two skills and the MCP server. Claude Code installs it from the `v0` tag. |
| `apps/web` | validationroom.com: the docs, the public receipt log and its API, the passport pages and badges, and the encryption checker. |
| `fixtures/` | Sample apps with planted flaws and fixed twins, run against a real local Supabase on every change. |

## What happens when you make a map

1. `map` finds the running app and refuses any address that isn't this machine. If the app's settings point at a hosted database it stops there.
2. `access.ts` in `packages/core` sends one `GET` request for each route and page found, with no session, and reads the answer as closed, open or unclear. On a Supabase app it also seeds a row in each table and asks for it as a visitor and as another user. `table-writes.ts` then tries to add, change and delete, and rolls every try back.
3. The answers are compared with `validationroom.map.json`. What nobody has agreed to is listed, and the owner says what is meant to be open.

The Claude Code plugin and the GitHub Action run the same command with `--check`, which leaves the file alone.

## What happens in a run

1. `start` runs local Supabase and builds its database from the app's migrations. `init` discovers the app and drafts a contract, `validationroom.yaml`, of rules in plain English. The owner's answers about what the app is for go to the models with the app's structure, and rules every app needs (secret keys, webhooks, debug routes) are added where they apply; the owner reads and edits the rules.
2. `verify` checks every address is local, discovers the app again, and seeds test users and rows through the local admin API.
3. On an app with its own sign-in, two test users sign in through the app instead. Each rule is planned into probe cases by the plugin that handles it. Each case is a real request made as one test user, through the database's API or the app's routes.
4. Each plugin's `judge()` turns what came back into an outcome. Judges are pure functions of the observations; no model is involved.
5. On a Supabase app the test rows and users are removed, even if something failed.
6. The report and receipt are written. In CI the receipt is signed with Sigstore and, if the repository chooses, published to the log, which chains entries by hash and publishes its head daily.

## Trust boundaries

The app under test is not trusted: ValidationRoom only reads its responses, and only on this machine. Plugins get test-user sessions, never the service-role key. AI models are not trusted: they suggest, and their output never reaches a result. The receipt log trusts only Sigstore-signed bundles whose signing identity matches the repository. The [threat model](threat-model.md) and the [assurance case](assurance-case.md) go into each of these.
