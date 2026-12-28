> **Kept as a record.** This was the build plan for the first releases, in December 2026. It isn't kept up to date. [ROADMAP.md](../../ROADMAP.md) says what is next and [CHANGELOG.md](../../CHANGELOG.md) what has shipped.

# Next build loop (from 11th December 2026)

All of this was built in a loop. Each unit is built, pushed to
main, and must pass CI (build-test and the fixture gate) before the next starts.
Any agent picking this up: work top to bottom, tick the box in this file when CI
is green, and don't start a unit until the one above it is done.

Rules for every unit: AGENTS.md applies (models suggest, evidence decides;
loopback only; synthetic data only; no secrets in output; plain British English).
No new npm dependencies: the lockfile is frozen and some build environments have
no network. Use node built-ins and the packages already installed.

Status on the 11th: A to E are built and CI is green. Not yet tried by a person:
the free providers against live endpoints, /repos on a real GitHub account, and
the cookie session against a real cookie-based app.

## A. Interactive shell  [x]

`validationroom` on a terminal shows the welcome screen, then a prompt
(`vr ›`) that takes slash commands, the way OpenCode and Claude Code do:

- `/help` lists the commands
- `/doctor`, `/init`, `/verify` run those commands in the current app folder
- `/report` prints the last report's summary
- `/models` shows which model vendors are set up and which model each uses
- `/connect` asks for a provider and key and saves it for future runs
- `/repos` lists GitHub repos to test (unit C)
- `/cd <folder>` changes the app folder
- `/exit` (also `/quit`, Ctrl-D) leaves

Plain commands (`validationroom verify`) keep working for CI and agents. With
no terminal (CI, pipes, MCP) nothing interactive happens.

Keys saved by `/connect` go in `~/.config/validationroom/credentials.json` with
file mode 0600, like `gh` and OpenCode do. They are read after the real
environment and .env files, and are never printed (only the last four
characters, in `/models`).

## B. Free models  [x]

Add two OpenAI-compatible providers through `@ai-sdk/openai` with a base URL:

- OpenRouter (`OPENROUTER_API_KEY`), default model `openrouter/free`
- OpenCode Zen (`OPENCODE_API_KEY`), default model a current free model

They are vendors like any other, so cross-vendor checking still works.
Free models often can't do strict structured output, so a structured request
that fails falls back to plain text with the schema in the prompt and the JSON
read out of the reply. Say in `/models` that free tiers may keep prompts for
training; our prompts contain table and column names, never data.

## C. GitHub repos  [x]

`/repos` (and `validationroom repos`) lists the user's GitHub repos using the
`gh` CLI's login if present, else `GITHUB_TOKEN`. Picking one clones it
(shallow) into `~/.validationroom/repos/<owner>/<repo>`, checks it has
`supabase/migrations`, runs `supabase start` there, and moves the shell into
that folder. Nothing is pushed back. Clear messages when Docker or the Supabase
CLI is missing, when the repo has no migrations, or when another local
Supabase is using the ports.

## D. App-route isolation  [x]

New rule type `route_isolation`: as test user B, call an app route with test
user A's seeded row id and fail if the response contains A's marker. It tests
the app's own server code (API routes, route handlers), which often reads with
the service key and so bypasses RLS. Needs:

- contract schema, generated types, AI rule drafting
- requests sent with the persona's Supabase session both as a Bearer token and
  as the `@supabase/ssr` cookie, so cookie-based apps see a signed-in user
- a new probe plugin (or an extension of next-route-auth)
- a flawed and a fixed fixture app in the gate, so CI proves it catches the
  flaw with no false failure

## E. Checks as YAML  [x]

A declarative check format a non-developer can write in 20 lines ("as user B,
request this; fail if the response contains user A's marker"), loaded from a
`checks/` folder and run by one built-in plugin. TypeScript plugins stay for
the hard cases.

## Second loop (from the evening of 11th December 2026)

The passport, policy and versioned method are built (0.2.0). These come next,
in order. F needs the owner to create the Supabase project; the rest can run
unattended once F is live.

## F. Public log live  [x]

Done on the 11th: free Supabase project `validationroom-log`, created through
Vercel's Supabase integration (keys set on the Vercel project directly,
Production only), migration applied with explicit grants. Still to do: this
repo's own signed receipt from CI, and the LOG_HEAD_SECRET for the daily job.

## F2. Post-quantum check  [x]

Built on the 11th (0.3.0): the `tls` rule, `validationroom pqc <site>`, the
free checker at /pqc, and the passive-handshake exception in SPEC §3.5.

## F-original. Public log live

Create the free Supabase project for the log, apply `supabase/migrations`, and
set `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` on the
Vercel project. The daily log-head job doubles as the project's keep-alive.
Publish this repo's own receipt from CI, so the first public passport is ours.

## G. Publish from CI by default  [x]

The GitHub Action signs and publishes on main by default, prints the passport
URL and badge markdown, and fails the check per the contract's policy. Docs
show making it a required check.

Done on the 11th (0.4.0): publish defaults to "auto" (public repos only, since a
published receipt is public), the job summary shows the passport link and
badge, and this repo runs the action on itself and publishes from main.
reynolds-uk/validationroom-example runs it from a separate repo with the npm
package, and has an open pull request with a planted flaw that it fails.
Alongside: CodeQL, OSV-Scanner, Gitleaks and OpenSSF Scorecard on every
push, and reports that lead with what broke and fold advisory notes away.

## H. Vercel deployment check  [ ]

A Vercel integration that runs as a deployment check: it reads the deployment's
commit SHA and passes only if the repo's passport has a passing receipt for
that commit. This is what ties a tested commit to a live deployment, so the
passport can say "deployed commit matches tested commit" truthfully.

## I. More checks  [ ]

Users changing their own role, plan or price; secret keys in the browser
bundle; views and functions that skip RLS (security definer); webhook routes
that don't check a signature. Each with a flawed and fixed fixture.

Done on the 11th (0.6.0): users changing their own role, plan, price or
credits (`protected_columns`, plugin vr/supabase-protected-columns, the
self-promotion fixture). Still to do: migration completeness (does the repo
rebuild match what the app expects), security-definer functions and views,
unsigned webhooks. On the 12th: secret keys in the browser (`client_secrets`,
plugin vr/client-secrets, added by `init` to every new contract), tested with
flawed and fixed app folders in its unit tests rather than a fixture app.

## J. Declared domain  [ ]

`/.well-known/validationroom.json` on the declared production URL, pointing at
the passport. The passport then shows "this domain links to this passport",
which is all it can honestly say about the domain.

## Decided on the 11th December, from the research

The research and the decisions are in the Claude Project
(decisions-proposed-2026-12-11 and research-2026-12-11-1 to -6). Supabase
stays the core and Lovable apps come first. These units follow H, I and J.

## K. Lovable apps  [ ] (partly done)

Run ValidationRoom on a real Lovable repo (TanStack Start with Supabase or
Lovable Cloud; migrations in supabase/migrations). Discover TanStack Start
server functions and API routes. Then change the headline from "Next.js apps"
to "apps on Supabase".

Done on the 11th and 12th (0.7.0): the Real apps workflow ran ValidationRoom
on 25 public Lovable apps with `init --no-ai`. 8 ran end to end, 3 had no
user-owned table, and 14 couldn't rebuild their database from their own
migrations. That led to: schema-only drafting (no AI key needed), seeding
that fills the rules' owner columns and reuses rows made by sign-up triggers,
self-referencing tables, doctor's migration checks and explanations, the guard
that keeps route probes off an app pointed at its hosted database, and the
headline change. On the 12th: TanStack Start server routes (`createFileRoute` with
server handlers, and the older `createServerFileRoute` and `createAPIFileRoute`)
are discovered, so `init` drafts route rules for them. Still to do: TanStack
Start server functions; a probe for
tables with no column to change; storage listing that returned HTTP 400 on
one app; Lovable Cloud projects.

## L. Permissions in the app's own code  [ ]

For Postgres apps without RLS (v0's Neon, Drizzle and Better Auth stack, and
apps built with Claude Code on plain Postgres): test users sign in through a
recipe in the contract, and route and YAML checks run against any server.

## M. Start a check from Lovable or Bolt  [ ]

A remote MCP server that starts the GitHub Action in the user's own repo and
returns the report, so people who never open a terminal can use it. No hosted
test machines.

## N. Listings  [ ]

The official MCP Registry (server.json is in the repo; the owner publishes
with mcp-publisher), Supabase's partner programme, then Claude and Cursor
listings.

## O. Local copies of apps whose migrations don't replay  [x]

From the 12th. On 25 public Lovable apps, 14 couldn't be tested because
`supabase start` stops at the first migration that fails on a fresh database.
`validationroom start` starts Supabase without the migrations and applies them
itself (packages/core/src/rebuild), working round the common causes and
recording what didn't apply as written. The report marks results on tables that
may differ from the live app. Done when CI is green, the fixture test on real
Postgres passes, and the real-apps run shows most of the 25 getting to verify.

Done on the 12th: on the same 25 apps, `validationroom start` built a local
copy of all 25 (13 needed working round), and 20 ran end to end, up from 8.
Of the other 5, 2 have no user-owned table (nothing to draft without AI) and
in 3 Supabase can't create test users because the sign-up trigger fails on the
local copy (two need a table made in the dashboard; one inserts the same
profile row twice).

