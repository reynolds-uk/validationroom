# ValidationRoom

[![ValidationRoom](https://validationroom.com/p/reynolds-uk/validationroom/badge.svg)](https://validationroom.com/p/reynolds-uk/validationroom) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/reynolds-uk/validationroom/badge)](https://scorecard.dev/viewer/?uri=github.com/reynolds-uk/validationroom) [![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18053/badge)](https://www.bestpractices.dev/projects/18053)

ValidationRoom checks that an app's data access rules actually work. It reads your app, writes down who should be able to see and change what, then creates test users and tries to break those rules, through the database and through the app's own routes. Each run produces a receipt tied to the commit it tested, signed when it runs in CI, and is added to the app's passport: its record of every run and where it stands now.

It's aimed at apps built with AI coding tools, where the same model often writes the code and then reviews it. ValidationRoom asks AI models what to test, ideally from more than one vendor, but a rule only fails if a test reproduces the failure.

Status: developer preview, version 0.22, [on npm](https://www.npmjs.com/package/validationroom). The design is in [SPEC.md](SPEC.md).

## What it covers

ValidationRoom works on any web app running on this machine, and goes deeper on apps that use Supabase. An app with no Supabase runs in app-only mode: the database tests are skipped (those rules come back `not_applicable`), the app's own routes, the pages it shows to a visitor, secret keys (in the code and in the scripts the running app serves) and webhooks are tested, and the receipt records `"mode": "app-only"` so a reader can tell. On a Supabase app the database and storage checks work whatever the front end is: we've run them on 25 public Lovable apps, built on Vite and on TanStack Start. `init` finds API routes in Next.js apps (route handlers), in TanStack Start apps (server routes, and it lists server functions) and, by pattern, in Express, Fastify and plain Node servers. In an app with no Supabase it asks which routes a visitor may use and whether more than one person signs in, and with one user the rules about one user reaching another's data are not applicable. When a repo's migrations can't rebuild its database (the most common problem on those Lovable apps), `npx validationroom doctor` says why and how to fix it. The encryption check (`npx validationroom pqc`) works for any public website.

- Supabase apps: API route checks for Next.js and TanStack Start, database and storage checks whatever the front end
- Row access between users, server-only tables, anonymous access, storage buckets, API route auth, and whether the app's own routes hand one user another's rows
- Users changing their own role, plan, price or credits, which isolation tests miss because the row is their own
- Checks every app gets: no secret key written into the code or reaching the browser, webhook routes that refuse unsigned requests, and debug or test routes that don't answer visitors who aren't signed in
- Your own checks, written in a few lines of YAML ([docs/checks.md](docs/checks.md)). A check can call a database function, or a server function in a TanStack Start app, to see whether it answers a visitor
- How your live site negotiates encryption, post-quantum key exchange included (`npx validationroom pqc your-app.com`, no setup needed). This is the only check that contacts anything outside your machine, with ordinary TLS handshakes.
- A local copy of your app, on your machine or in CI. It won't test a live site.

## If your coding agent already writes tests

Keep them. ValidationRoom checks something different. The agent that writes an app and then tests it is checking its own reading of the request; ValidationRoom is a separate tool, and every result comes from a real request, never from a model. Its test users try what they shouldn't (another user's rows, someone else's id in a route, making themselves admin) rather than the intended journey. Each run leaves a receipt tied to the commit, signed in CI and on a public log, that someone else can check. And the rules live in the repo and run on every push, so a later change that breaks one is caught. Claude Code, Cursor and other agents can run it through MCP and fix what it finds.

## Quick start

From your app's folder:

```bash
npx validationroom map
```

It asks your running app who can reach what: which routes and pages answer a stranger and, on a Supabase app, whether one user is given another's rows. You tick what is meant to be open and it saves the answer in `validationroom.map.json`. Commit that file, run the command after a change, and it says what opened up. It sends only `GET` requests and needs no rules, AI key or account. [More about the map](https://validationroom.com/docs/map).

In Claude Code, the plugin runs this by itself. When Claude finishes a turn that changed server code, sign-in, migrations or access rules, it asks the app again and tells Claude the request that got through if something opened up.

```bash
claude plugin marketplace add reynolds-uk/validationroom
claude plugin install validationroom@validationroom
```

Then type `/validationroom:map` in Claude Code with your app running. [More about the plugin](https://validationroom.com/docs/claude-code).

To test what a signed-in user can do to someone else's data as well:

```bash
npx validationroom start   # local Supabase, built from your migrations
npx validationroom
```

`start` starts local Supabase and builds the database from the migrations in your repo. Many apps built with AI tools have migrations that `supabase start` can't replay on a fresh database (a row for a user that only exists in the live project, a policy created twice, a table made in the dashboard). `start` works round these, changes none of your files, and says which tables, if any, may not match your live app; the report repeats it next to each result it affects. If you'd rather use `supabase start` yourself, that works too.

The second command checks your setup and opens a session with slash commands: `/map`, `/start`, `/init`, `/verify`, `/report`, `/passport`, `/models`, `/connect` (add an AI key, free Google, OpenRouter and OpenCode Zen models included), `/disconnect` (remove one), `/repos` (pick one of your GitHub repos, clone it and start its Supabase), `/cd` and `/exit`. The same commands work without the session (`npx validationroom verify`), for CI and agents. You type the long name once: everything after that is a short slash command in the session. If you'd like a shorter name in your terminal, install it with `npm install -g validationroom` and type `vr` instead.

`init` reads the app first and says what it found: which tables only the server can touch, which views and routes there are, and whether anyone signs in. It asks whether that's right, then what the app is for, who uses it and what must never happen. Then it drafts the rules the app should follow, asking you about any it isn't sure of, and writes them to `validationroom.yaml`. Some rules are journeys: checks in several steps, for things like a slot being booked twice. `verify` runs the checks and prints what got through, then lists every way into your data it found and how much of each a rule tests. The report names each part that no rule covers. Both are saved with a report and a receipt in `.validationroom/`. You can run the setup check on its own with `npx validationroom doctor`, and see word for word what would be sent to AI models with `npx validationroom prompts` (it sends nothing).

After a run, `validationroom passport` (or `/passport`) shows the app's record. A `policy:` block in the contract decides what counts as a pass in CI; a proven failure always fails. The [docs](https://validationroom.com/docs) cover both.

You don't have to set any Supabase URLs or keys: they are read from `supabase status`. The app you start for `verify` must use the local Supabase too. If its `.env.local` points at your hosted project, run `npx validationroom use-local`, which writes the local values to `.env.development.local`; until you do, `verify` skips the tests that go through the app so nothing reaches real data, and says why. AI keys come from the environment, `.env.local` or `.env` in the app folder, or `/connect`.

It also runs as a GitHub Action, and as an MCP server so coding agents can use it:

```bash
claude mcp add validationroom -- npx -y validationroom mcp
```

The MCP tools are `vr_doctor` (start here: does the project fit, and what's missing), `vr_start` (local Supabase, built from the migrations), `vr_init`, `vr_answer_question`, `vr_verify`, `vr_get_report` and `vr_get_fix_prompts`. They work on the folder the server was started in unless you pass `app_dir`, and every result names the folder it used.

You need Node 22. On a Supabase app you also need Docker and the Supabase CLI; on any other app you start it with its usual command and run ValidationRoom next to it. An AI key is optional: without one, `init` drafts the rules from the database schema alone (tables with a column holding the signed-in user's id, columns such as `role` or `plan`, private storage buckets), and `init --no-ai` does the same when you have a key. With a key, the draft also covers API routes; OpenRouter and OpenCode Zen have free models, and Anthropic, OpenAI and Google work too. The [quickstart](https://validationroom.com/docs) has the details.

## Apps with their own sign-in

An app with its own accounts and no Supabase can be tested with two signed-in users. An `auth:` block in the contract says which requests sign a user up and in, and an `ownership` rule names the requests that make, read, change and delete a record. One made-up user makes a record; a second tries to read, change and delete it. The session has to be a cookie, and sign-in that needs a confirmed email or a captcha stops the run with the reason. See [docs/checks.md](docs/checks.md).

## Stop a merge or a release

The GitHub Action runs on every push and pull request, with or without Supabase, and fails the job when a rule is broken. [examples/release-gate](examples/release-gate) has a workflow to copy and a small app that shows the check passing and failing. GitHub can require the check before a merge. Vercel can hold a production build back until it passes: [docs/vercel.md](docs/vercel.md). `npx validationroom export` writes the result as an in-toto test-result statement for tools that read that format.

## How this repository is checked

ValidationRoom runs on itself. [validationroom.yaml](validationroom.yaml) says that the public log can only grow through the server after it has checked a signature, that nobody can change or delete what is already in it, and that validationroom.com offers TLS 1.3 and post-quantum key exchange. Every push runs it with the GitHub Action in [action/](action/), and the signed result from `main` is published: that is the badge at the top, and the [passport](https://validationroom.com/p/reynolds-uk/validationroom) shows every run.

The site has no user accounts or personal data, so its own contract is small. [validationroom-example](https://github.com/reynolds-uk/validationroom-example) is a small expenses app with real per-user data, tested the same way from its own repo with the published npm package. It has an open pull request with a planted flaw, where ValidationRoom's comment shows one test user reading another's expense.

Other checks run on every push without any AI model involved: CodeQL for the code, OSV-Scanner for known vulnerabilities in the dependencies, Gitleaks for secrets in the git history, and OpenSSF Scorecard for how the project is run. Twelve sample apps, six with a planted flaw and six fixed, check that ValidationRoom finds what it should and nothing more. The workflows are in [.github/workflows](.github/workflows), and [SECURITY.md](SECURITY.md) says how to report a problem.

## Contributing

The simplest contribution is a check written in YAML: see [docs/checks.md](docs/checks.md). Bigger checks are TypeScript plugins; the interface is in SPEC.md §9 and [docs/plugin-sdk.md](docs/plugin-sdk.md). The [roadmap](ROADMAP.md) says what's planned for the next year, and [docs/architecture.md](docs/architecture.md) how the code is laid out. [CONTRIBUTING.md](CONTRIBUTING.md) says how to send a change, [GOVERNANCE.md](GOVERNANCE.md) who decides, and the [code of conduct](CODE_OF_CONDUCT.md) how we treat each other. [CHANGELOG.md](CHANGELOG.md) lists what each version changed, and the [assurance case](docs/assurance-case.md) why we think ValidationRoom meets its security requirements.

## Licence

Apache-2.0. Company details are on the [legal page](https://validationroom.com/legal).
