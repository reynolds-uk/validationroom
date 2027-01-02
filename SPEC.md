# ValidationRoom specification

**Status:** Live, version 0.25 · **Owner:** David Reynolds · **Started:** 10th December 2026
**Purpose:** The single source of truth for what ValidationRoom does and how it works. Build from this. Every change to scope goes in this file first. Planned work is in `ROADMAP.md`.

---

## 1. What it is (one sentence)

ValidationRoom is an open-source framework that **independently verifies that an app behaves the way its owner intended**. Models from several AI vendors propose what to test, deterministic probes prove the results, and the output is a **signed receipt bound to that exact version of the app**, which anyone can check.

## 2. Job, problem, gain

| | |
|---|---|
| **Job** | "My AI just built or changed my app. Tell me, independently, whether it does what I meant and nothing I didn't, and prove it to anyone who needs to know." |
| **Problem** | The vendor whose model wrote the code also reviews it. Reviews read code instead of testing behaviour. Results are lists for the builder, not evidence for anyone else. Nothing re-checks automatically when the app changes. |
| **Gain** | Ship with confidence. Get fixes in a form your agent can act on. Have a portable receipt that a client, IT approver, user or AI agent can verify without trusting you. |

## 3. Non-negotiable principles

1. **Models suggest, evidence decides.** No model output is ever a verdict. A check fails only if a probe reproduced the failure.
2. **Independence.** Models from a vendor other than the one that built the app take part whenever they are configured, and the receipt names every model used and whether a second vendor checked the first (`cross_vendor`). One vendor is enough to run; the CLI says when no second vendor checked.
3. **Honest outcomes.** Every rule ends in one of five states: `proven_fail`, `not_reproduced`, `advisory`, `not_tested`, `not_applicable`. There is no overall "secure" or "safe" verdict, ever.
4. **Bound and expiring.** A receipt describes one commit, one schema and one contract. Any change makes it stale, and it expires after 30 days regardless.
5. **Local-first.** Active probes (test users, seeded data, reads and writes) run only against systems on the user's own machine or CI, never remotely. The one exception is passive: the `tls` rule and `validationroom pqc` make ordinary TLS handshakes with a public HTTPS endpoint, the same a browser makes, sending no request and reading nothing from the app. In a contract they may only reach the URL the contract names. (Owner's decision, 11th December 2026.)
6. **Synthetic data only.** Probes create and use their own marked test records, and a rule's outcome rests on those alone. The access map (§7) reads what the local app answers, which can include data already in the local copy; it keeps the names of the fields and no value. A hosted database is never reached, and no model sees response bodies.
7. **Open rail, stewarded centre.** Code and spec are Apache-2.0. The spec, the plugin registry and the public receipt log are run by ValidationRoom.
8. **Lean cost.** Users bring their own model keys and compute. Nothing runs on a schedule. Cost is logged on every run.

## 4. Scope

### In scope now
- **Target stack:** JavaScript and TypeScript web apps that run on the user's machine. Routes are read from Next.js, React Router, Remix, SvelteKit, Nuxt, Astro and TanStack Start files, and by pattern from NestJS, Express, Fastify, Hono, Koa and plain Node servers. Next.js (App Router) or TanStack Start + Supabase (Auth, Postgres/RLS, PostgREST, Storage) get the most: run **locally** via `validationroom start` (or `supabase start`) plus `next build && next start`, either on a laptop or inside GitHub Actions. An app with no Supabase runs in **app-only mode** (§7a).
- **Property family:** **data access control**, meaning who can read, write and delete what, through the database and through the app's own API routes. Plus checks every app gets where they apply (no secret key written into the code or reaching the browser, webhook routes that check signatures, debug routes that need sign-in; §7), and one passive check of the live site's encryption (the `tls` rule, §3.5).
- **Interfaces:** CLI, MCP server, GitHub Action and a Claude Code plugin. No one coding agent is assumed: `map --check` works from any that can run a command.
- **Outputs:** the access map (`validationroom.map.json`), the contract file (`validationroom.yaml`), a receipt (JSON, signed in CI), a human-readable report (Markdown), fix prompts, and the app's passport (§8a).
- **Public pieces:** the public receipt log, a verify page and API, a plugin registry (read-only, first-party plugins listed), and the docs site.
- **Extensibility:** checks written in YAML (`docs/checks.md`), the plugin SDK, and the first-party plugins (§9).
- **Multi-vendor AI:** through the Vercel AI SDK and AI Gateway, using the user's own keys (BYOK), with direct provider keys also supported.

### Not in scope yet (deliberately)
- Active testing of remote, preview or production deployments; the hosted runner; domain challenges. These wait for legal review.
- Vercel Marketplace integration. (Holding a Vercel release until the GitHub Action passes works today: `docs/vercel.md`.)
- Other backends (Firebase, Clerk, Prisma/Neon), Stripe, payments, journeys that check features work rather than that a rule holds, MCP servers as test targets → **later**
- Accounts, billing, dashboards → **not planned**

## 5. User journeys

**J1: Developer (CLI)**
```bash
npx validationroom demo      # runs examples/release-gate in a temporary folder, takes its sign-in check out, maps it and puts the check back; reads nothing of the user's
npx validationroom init      # discovers the app, drafts rules with 2+ vendors (or from the schema alone with no key or --no-ai), asks plain-English questions, writes validationroom.yaml
npx validationroom verify    # seeds test users, runs probes, writes .validationroom/receipt.json + report.md
npx validationroom publish   # optional: posts the receipt to the public log (CI-signed receipts only)
```

**J2: AI agent (MCP)**
```bash
claude mcp add validationroom -- npx -y validationroom mcp
```
Tools exposed: `vr_doctor`, `vr_init`, `vr_answer_question`, `vr_verify`, `vr_get_report`, `vr_get_fix_prompts`. The server's instructions and the main tool descriptions state the supported stack, so an agent can stop early on a project that doesn't fit. Init and verify check, in order, for a Supabase project, a contract (verify), and the Supabase CLI, Docker and local Supabase, and name the folder in every message.

The agent drafts, asks the human to confirm the rules, runs a verify, reads the fix prompts, fixes, and re-verifies.

**J3: CI (GitHub Action)**
```yaml
- uses: reynolds-uk/validationroom/action@v0
```
- Runs on every pull request and on main, with `timeout-minutes: 15` and cancel-in-progress concurrency.
- Comments the report on the PR.
- Fails the job when the run doesn't meet the contract's policy; a `proven_fail` always fails.
- Signs with GitHub OIDC (Sigstore).
- Publishes to the log only from pushes to main. `publish: auto` (the default) publishes for public repos only, because a published receipt is public; `true` and `false` override it. Runs that finished are published whether they passed or failed; a crashed run is not. A published receipt (`verify --public-receipt`) keeps each failed rule and its outcome but not which request got through, which stays in the job's report. The job summary shows the passport link and badge.
- ValidationRoom's own repo runs it on itself (`.github/workflows/validationroom.yml`).

**J4: Reader (anyone)**
- `validationroom.com/r/<receipt-id>` shows the human view.
- `npx validationroom check <receipt.json|id>` verifies the signature, the log inclusion and the staleness against the current commit, offline where possible.
- `npx validationroom export` (added in 0.18) writes a receipt as an in-toto Statement v1 about the git commit, with the test-result predicate v0.1. The mapping is in `docs/receipt-format.md`. It is a view of the receipt, never signed by the command, and never the source of an outcome.

## 6. How a run works (the pipeline)

| # | Step | Done by | Output |
|---|---|---|---|
| 0 | **Build the local copy** | Deterministic | `validationroom start`: local Supabase started without the app's migrations, which are then applied in order. A file that fails on a fresh database is applied a statement at a time: failed row inserts are skipped, something created twice keeps its first version, changes only Supabase may make are skipped, and anything else is retried after the later migrations. `.validationroom/local-copy.json` lists every statement that didn't apply as written (its kind, table and the first line of the error, never its values), and the report marks results on tables whose structure or policies may differ from the live app. Optional: a local Supabase the user started is used as it is. |
| 1 | **Discover** | Deterministic | `app-model.json`: tables, columns, RLS policies, storage buckets, auth settings, API routes and their HTTP methods (Next.js route handlers, and TanStack Start server routes read from the path string in each route file), all introspected from the local DB and the source. No data rows. |
| 2 | **Propose rules** | 2–3 models from different vendors, in parallel | Candidate rules in contract format. The merge step keeps the rules everyone agreed on and turns conflicts into plain-English questions for the human. |
| 3 | **Confirm** | Human (CLI prompt or MCP question) | `validationroom.yaml` committed to the repo. Later runs only ask about *new* tables and routes. |
| 4 | **Hypothesise** | All models, merged | Extra test cases, expressed **only as parameters to registered probe types** (e.g. route + method + persona + target id). Anything that can't map to a probe is dropped or marked `advisory`. |
| 5 | **Seed** | Deterministic | Synthetic personas (`vr_a`, `vr_b`, `vr_admin`, `anon`) created via the local Supabase admin API. Each owns marked rows (`VR-<run>-A…`). |
| 6 | **Probe** | Deterministic plugins | For each rule × persona × operation: request, status, a structural fingerprint of the response and a marker match. Bodies are kept locally and redacted. |
| 7 | **Judge** | Deterministic | An outcome per rule (§3.3), with evidence references. |
| 8 | **Explain** | 1 cheap model | A plain-English summary plus a fix prompt per `proven_fail`. Explains only, never decides. |
| 9 | **Sign and write** | Deterministic | Receipt, report and fix prompts. Signed if running in CI. |
| 10 | **Teardown** | Deterministic | Personas and rows removed. |

**Caching:** rules are cached against a hash of the app model. Hypotheses are regenerated only for changed tables and routes. A verify with no schema or route changes makes **zero** model calls apart from the explain step.

## 7. The contract (`validationroom.yaml`)

```yaml
version: 0.1
app:
  name: expenses-portal
  url: https://expenses.acme.example   # declared, never tested
  owner: Finance operations            # declared
  data: personal                       # none | internal | personal | sensitive
  intent:                              # the owner's own words; never a test on its own
    purpose: Staff claim expenses and managers approve them.
    users: Staff, and managers who approve claims.
    never: ["A member of staff sees someone else's expenses.", "Staff approve their own claims."]
policy:
  fail_on_not_tested: true             # a proven failure always fails
  min_coverage: 0.8                    # share of tables with a rule
personas:
  member: { role: authenticated }
  admin:  { role: authenticated, claims: { app_role: admin } }
rules:
  - id: expenses-owner-only
    type: isolation              # each user only sees/changes their own rows
    table: public.expenses
    owner: user_id               # column linking a row to auth.uid()
    operations: [select, update, delete]
    plain: "Staff can only see and change their own expenses."
  - id: expenses-admin-read
    type: role_access
    table: public.expenses
    role: admin
    operations: [select]
    plain: "Admins can see everyone's expenses."
  - id: no-public-data
    type: private                # anonymous visitors can't read
    tables: [public.expenses, public.profiles]
  - id: receipts-bucket
    type: storage_private
    bucket: receipts
    owner_path: "{uid}/*"
  - id: api-requires-login
    type: route_auth
    routes: ["POST /api/expenses", "GET /api/expenses/*"]
out_of_scope:
  - "Payment flows"
```

**Rule types:** `isolation`, `team_isolation`, `role_access`, `private`, `storage_private`, `route_auth`, `route_isolation`, `protected_columns`, `check`, `journey`, `tls`, `client_secrets`, `webhook_signature`, `private_content`, `ownership`. Each one maps to one or more probe plugins.

Every prompt passes one last check before it is sent (added in 0.8.1): if the instructions or prompt look like they hold a JSON Web Token, a Supabase, AI-vendor, GitHub or AWS key, a private key, a database URL with a password, a bearer token or a seed marker, the request is refused and nothing is sent. `validationroom prompts` prints every prompt for an app, word for word, without sending anything. The fixture gate also records every network connection a full run opens and fails if any goes anywhere but this machine (§3.2).

`team_isolation` (added in 0.24.0) is for rows that teammates share. `team` names the column that leads to the team, directly or through parents by foreign key, and `members` the table that says who is in which team. The seed step gives each test user a team of their own and makes sure their membership is an active one. Each of two users then tries the other's rows by id. On the members table, `insert` means getting in: adding a membership for oneself, and moving one's own to the other team. Nothing is taken as refused unless a member can read their own team's row first. When a write gets through, the runner puts the run's own rows back before the next case (`packages/core/src/seed/repair.ts`), with the service-role key, which plugins never see. `init` drafts the rules from table names and foreign keys. A read that any signed-in user may make is tested, and one that anybody at all may make is taken as meant.

`app.intent` (added in 0.8.0) is what the owner says the app is for: `purpose`, `users`, and `never`, a list of things that must never happen. `init` asks for it on a terminal, takes it as `--purpose`, `--users` and `--never`, and over MCP as `vr_init`'s `purpose`, `users` and `never`. It is sent to each model with the app model, quoted as the owner's description rather than as instructions, and it is part of the rules cache key. Models may propose `journey` rules from it. It never sets an outcome (§3.1): every rule drafted from it is still decided by a probe's `judge()`. Without a model it is kept in the contract and nothing is drafted from it. A re-run of `init` keeps it, and keeps every other field of `app`, `policy` and the rest of the existing contract.

With no AI key, or with `init --no-ai`, the rules are drafted deterministically from the schema (added in 0.7.0): an `isolation` rule and an anonymous `private` rule for each `public` table with a column that holds the signed-in user's id (a foreign key to `auth.users`, directly or through a table keyed by it, or an id column named like `user_id`), a `protected_columns` rule for columns such as `role`, `plan` or `credits` on those tables, and a `storage_private` rule with `owner_path: "{uid}/*"` for each private bucket. In an app with teams, rows that lead to a team get a `team_isolation` rule in place of `isolation`, unless their policies are only about the user (added in 0.24.0). A table whose own read policy is `true` for everyone gets only `update` and `delete` checked and no `private` rule; one readable by any signed-in user keeps the `private` rule. No route rules are drafted this way. No model is involved, so the draft is the same every time for the same schema.

The access map (`validationroom map`, added in 0.21) says who can reach what without a contract. It sends the running app one GET request for each GET route and page it finds, with no session and with a made-up id for a variable part, and leaves out paths whose name says that asking does something. On a Supabase app with local Supabase running it seeds a row for each public table through the same path as verify, asks for `vr_a`'s row as a visitor and as `vr_b`, and tears the rows down. Since 0.27 it also tries to add to, change and delete from each table as both (`packages/core/src/table-writes.ts`). Each try is a transaction on the local database, with the role and the claims the API would set, and is always rolled back. It is open when a row was touched, or when a constraint that is only looked at after the policies held it back; closed when Postgres refused with `42501` or touched nothing; and unclear for any other error. A signed-in user adding a row of their own is closed, and one in another user's name is open. A change to a table that an older map only asked to read is reported as `not asked` until a person answers. Fixed code reads each answer (`packages/core/src/access.ts`): closed for a 401, a 403, a redirect to another address, or a short body that says no in words; open for any other 2xx that isn't a web page, an empty list included; page for a web page outside `/api`; and unclear for everything else, which is never counted as closed. Field names from an answer are shown and no value is shown or kept. The result is saved in `validationroom.map.json`, sorted, one line for each way in, with no dates. Something that was closed and now answers keeps its `closed` line until a person at a terminal says it is meant to be open, so it is reported on every run. A route in the contract's `routes.public` counts as meant to be open. For each way in that is open on purpose the file also keeps the names of the fields it gave, under `what a visitor gets` and `what another user gets` (added in 0.23.3). A field that isn't in that list is reported on every run until a person agrees to it; it is a warning and doesn't change the exit code. No model takes part. The map is not evidence for a receipt: a receipt records rules.

The Claude Code plugin (`claude-plugin/`, added in 0.22) runs the map from Claude Code's `Stop` hook. A script with no dependencies compares file sizes and times with the start of the session, and asks the app only when a changed file could affect who can reach what: server code, migrations, pages, and files whose name has to do with sign-in or access. It runs `map --check --json` at the plugin's own version, so nothing in the project is written. It stops the agent when something that was closed answers, or when a new way in answers and nobody has said it should. It does so at most twice in a turn and twice for one way in, and otherwise tells the person in a line. When the app isn't running, its settings point at hosted data or no answer was clear, it says the change wasn't tested and keeps it waiting for a run that can test it.

`validationroom setup` (0.26) does what has to be done once. It runs the map, asks which coding agents change the app, and for each one ticked adds the Claude Code plugin with the `claude` command, an entry in the project's `.cursor/hooks.json` or `.codex/hooks.json`, or a marked block of instructions in `AGENTS.md`. Nothing is ticked as open for the owner. It writes nothing when the app couldn't be asked. It also asks whether ValidationRoom may start the app for a check when the app isn't running. That answer is kept outside the project, for that folder and that start script only, and the app is stopped after the check. `setup --remove` takes out everything but the map.

The owner's answers come from the owner (0.22). `vr_map` and `vr_propose_rules` use MCP elicitation, a form the client shows the person, when the client supports it. Without it the map's question is only asked at a terminal, and each suggested rule is returned as a question for the agent to put to the person. Rules an agent suggests are read by the same code as a model's: a rule that names a table, column or storage bucket the app doesn't have is left out. Fix prompts are built by fixed code from the request that got through (`packages/cli/src/evidence-fixes.ts`) unless a model wrote them.

The plugin's check doesn't take an answer from the wrong program (0.23). Using `lsof` and `ps`, it finds what is listening on the app's port. If that runs from a folder with a `package.json` outside this repository, or was started before the newest change and isn't a command known to reload, the change is reported as not tested. When neither can be told, the answer is used.

The GitHub Action checks the saved map as well as the contract, and runs on either (0.23). `validationroom comment` writes one comment for each app in a pull request, led by what is open that nobody has agreed to, then ways in the pull request itself marks as open (found by comparing the map with the one on the base branch), then rules that broke. Text from the app is escaped in it. The job fails when something is open that nobody has agreed to, when a secret key is exposed, or as the contract's policy decides. Since 0.27.0 that includes what the saved map has as open without anybody's word, listed apart from what opened up, and a saved map that couldn't be checked. `map`, the comment and the job take their answer from the same code (`packages/cli/src/map-verdict.ts`), and a CI job asks GitHub what the action came to in each case.

A command given no app address uses the one the app last answered at, kept in the person's own config folder, then the port in the project's script, `.env` or Vite settings, then port 3000 (0.22). Only local addresses are kept.

Nothing is sent to the app itself unless its own settings keep it on local data (added in 0.7.0, made to cover every rule in 0.21). Verify reads the app folder's `.env.development.local`, `.env.local`, `.env.development` and `.env`, in the order the dev server does; those of the folders above it, up to the top of the repository; those of a `server`, `backend` or `api` folder inside it; and the environment it was run with. A plain Node server reads only `.env`, so for an app with no layering dev server a local value in one file doesn't cancel a hosted one in another. If a database address of any common kind, or a Firebase project with no emulator, points anywhere but this machine, the run sends the app no request of any type, signs nobody up, and every rule that needed the app comes back `not_tested` with the reason. The decision is made from the settings alone, never from which rules the contract holds. `--app-uses-local-data` (or `VR_APP_USES_LOCAL_DATA=1`; `--app-uses-local-supabase` still works) says the app was started with local data another way. The GitHub Action sets it for a Supabase app, because it starts the app with the local values, and for any other app only when its `app-uses-local-data` input is `true`. `validationroom use-local` writes the local values for the Supabase settings the app already uses to `.env.development.local` and checks that git ignores it. The runner can only see the app's address, which is local either way, so this guards the one path by which a run could otherwise reach real data. It can't see an address written into the code or fetched from a secrets service at start-up.

A `journey` (added in 0.8.0) is a check in up to 20 steps, run in order as one or more test users. Steps with `expect` set the journey up and must succeed, or the rule is `not_tested`; steps with `fail_if` are what's tested, and the first one that matches makes the rule `proven_fail`. `save` carries a field from one step's response to later steps as `{name}`; `{vr_a.user}` is a test user's id and `{marker}` a test marker. Journeys are how intent that takes more than one request ("a slot can't be booked twice") is proven by the same deterministic judge as everything else. The judge is pure; the plugin's runner only stops early.

`protected_columns` (added in 0.6.0) names columns a user must not change on their own rows, such as `role`, `plan`, `price` or `credits`. Isolation rules miss this, because the row is the user's own. Test user `vr_a` tries to set each column on their own seeded row to a different value (from `values:` when the rule gives one, otherwise another enum or check-constraint value, the opposite boolean or a larger number) and reads it back. It is `proven_fail` only when the new value is read back, `not_tested` when the database refuses the value itself (HTTP 400), and the original value is put back after a failure. `init` proposes it for columns like these.

`tls` (added in 0.3.0) checks how the app's public HTTPS endpoint negotiates encryption: post-quantum key exchange (X25519MLKEM768, RFC 10024), TLS 1.3, and refusing TLS 1.0 and 1.1. `require:` lists what must hold; the default is TLS 1.3 and no legacy protocols, with post-quantum key exchange opt-in. It uses passive handshakes only (§3.5) and defaults to `app.url`.

`client_secrets` (added in 0.10.0) checks that no secret key is written into the app's code or reaches the browser. It reads files on this machine only: the built browser bundle when the app has been built (`.next/static`, `dist` without its server folder, `build`, `out`, `.output/public`) and the source files git tracks. It looks for keys by their shape (a Supabase key whose role is `service_role`, `sb_secret_` keys, live Stripe keys, Anthropic and OpenAI keys, AWS access keys, GitHub tokens and private key blocks) and for environment variables with a browser prefix (`NEXT_PUBLIC_`, `VITE_` and the like) whose names say they are secret, which the framework copies into the bundle. A key written into any tracked file is `proven_fail` wherever the file runs, since it is in the repo for anyone who can read it; a browser variable named as a secret is `proven_fail` in browser code and only mentioned in server code. Supabase's public local demo keys don't count in the source, but do in a built bundle. Values are never recorded, only the kind of key, the file and the line. `init` adds this rule to every new contract. From 0.17.0 (plugin 0.3.0) it also fetches the running app's front page and up to 40 same-origin scripts it names (5 MB each at most) from the app's loopback address and scans them the same way; a finding is placed as "a served script". If the app isn't running, the detail says its scripts weren't read, and a run with no findings stays `not_reproduced`. Publishable keys, such as a Supabase anon key, are not findings.

`webhook_signature` (added in 0.11.0) checks that webhook routes refuse a request they can't trust. It sends each route two made-up events marked `VR-webhook-…` as an anonymous caller on the local app: one with no signature, and one with signature headers in the shapes Stripe, GitHub, Svix and Standard Webhooks use but values that can't verify. A 2xx answer to either is `proven_fail`; 4xx answers to both are `not_reproduced`; a 404, 405 or 5xx, or no answer, is `not_tested`. `init` adds this rule when discovery finds POST routes whose path names webhooks or hooks, and a `route_auth` rule for routes with a debug, test, seed, reset or dev segment, so those don't answer anonymous visitors.

`ownership` (added in 0.19) is for an app with its own sign-in and no Supabase project. The contract's optional `auth:` block (`sign_in`, and optionally `sign_up`, `fields` and `extra`) says which JSON requests sign a user up and in. In an app-only run with an `auth:` block and at least one `ownership` rule, the run signs up and signs in two made-up users, `user_a` and `user_b`, once, with addresses at `validationroom.test` and random passwords, and keeps the cookies the app sets. Passwords and cookies are held in memory only and are in no receipt, report, log or evidence. The rule names `create` and `body` (holding `{marker}`), `read`, and optionally `change`, `delete` and `record_id`. The plugin (`vr/ownership` 0.1.0) has `user_a` make a record and read it back (the control), then has `user_b` read, change and delete it, with `user_a` reading again after each write. `judge()` gives `proven_fail` when `user_b`'s read held the marker, or `user_a` afterwards found the second marker or the record gone; `not_tested` when the control failed or the rule is malformed; `not_reproduced` otherwise. The observation records which steps got through and no response text. The runner decides before the plugin: `not_applicable` in Supabase mode and in an app with one user; `not_tested` with no `auth:` block, or when sign-in failed, with the reason (a captcha, a confirmed email, no cookie set, the app not running). Sign-in is never worked round. The made-up users are not removed. The receipt's `mode` stays `app-only`.

Since 0.23 the session may be a cookie, a token or both. A token is taken from the place `auth.token` names, or from the first of a fixed list of usual places, and is sent as `Authorization: Bearer`. The owner can supply two test accounts or two sessions in settings (`VR_USER_A_EMAIL` and `_PASSWORD`, or `_COOKIE`, or `_TOKEN`, and the same for `B`); a supplied account isn't signed up, two supplied sessions need no `auth:` block, and two that are the same are refused with `not_tested`. With no `record_id`, the plugin (0.2.0) takes the id at the top of the answer, then in the one part that holds the marker, then in the only part that has one, and otherwise doesn't guess. On an app with no Supabase project, `init` drafts the `auth:` block and an `ownership` rule for each pair of routes that makes a record and reads it by id, by reading the code (`packages/ai/src/ownership.ts`). It adds a rule only when the owner says yes to it, and never when it can't ask. A wrong draft can't pass, because the control fails first.

`private_content` (added in 0.17) checks that a page or route doesn't show private content to a visitor who isn't signed in. It fetches each listed route as an anonymous caller on the local app, without following a redirect, and looks in the answer for each string in `must_not_contain`. In an app with no Supabase project the strings are made-up text the owner knows is private test data. With a Supabase project, `marker:<table>` stands for the made-up marker the seed step wrote into that table. Finding any listed string is `proven_fail`. Not finding one, with a 2xx answer, a redirect, a 401 or a 403, is `not_reproduced`. A 404, a 5xx or no answer is `not_tested`. The answer is never kept: the observation records which entry in the list was found, by its place, and nothing around it. `init` doesn't draft this rule, because the strings are the owner's.

`route_isolation` (added in 0.1.4) tests the app's own server code: test user B calls a route that takes a row id with test user A's id, after A has shown the route returns A's own row. `check` (added in 0.1.4) is a check written in YAML: one request as one test user and when it counts as a failure; see docs/checks.md. Since 0.4.0 a check can send a `body`, and `fail_if.status` takes lists and `not` (`not 401, 403`), so a check can say what a refusal must look like. A `PATCH` to Supabase without a body comes back `not_tested`, because PostgREST does nothing with an empty one.

A `private` rule may set `signed_in: true`. Then signed-in test users must not read the tables either, which fits apps where only the server (service role) touches the data, such as RLS on with no policies. Added in 0.1.2 after the first run on a real app of that shape.

A `private` rule may name a view as well as a table (added in 0.13.0). Discovery records each view and materialised view in `public`: whether it runs with the caller's rights (`security_invoker`), whether `anon` and `authenticated` may select from it, and the tables it reads. A view holds no rows of its own, so the tables it reads are seeded, and the probe asks the view for one row and keeps nothing from it but whether a row came back. A row is `proven_fail`. A refusal is `not_reproduced`, and so is an empty answer from a view that runs with the caller's rights. An empty answer from a view that runs with its owner's rights is `not_tested`: the tables' row rules don't apply to such a view, so it would show real rows even though it showed none for the test data (a view of totals above a threshold, say). Views the API serves count towards table coverage. `init` adds a `private` rule, with `signed_in: true`, for served views that run with their owner's rights over tables with row level security. This came from a run on a real app whose nine tables were all closed while three such views were never tried.

`init` drops rules about signed-in users (`isolation`, `role_access`, `route_isolation`, `protected_columns`, `route_auth`) that a model drafted for an app that signs nobody in with Supabase, and says which (added in 0.13.0). The test is deterministic: no column points at a user, no policy uses `auth.uid()`, and no source file calls Supabase sign-in.

`verify` ends with the ways into the app's data (added in 0.14.0): tables, views the API serves, database functions the API can call, storage buckets, API routes, server actions and edge functions, each with how many a rule in the contract tests. Each part with no rule is then listed by name in the report under "No rule covers", with the reason it matters; these are notes, not outcomes, and never fail a run. Next.js server actions and Supabase edge functions are found and listed, but nothing tests them yet, and the list says so. A database function counts as tested when a `check` or `journey` calls it (`supabase:/rest/v1/rpc/<name>`). A TanStack Start server function (`createServerFn`, read from the source with its name, file and method) counts as tested when a `check` calls it (`METHOD serverfn:<name>`, added in 0.16.0): the check reads the function's address from the module the app's dev server gives the browser, calls it with no input, with the headers a browser on the app's own pages sends, and reports a thrown error or an answer of 404, 405 or 5xx as not tested, because that shows nothing about who may call. `init` doesn't draft those calls, because calling a function runs code that can change rows the run didn't seed (principle 3), so the owner chooses which to call and the list says how. It replaces the line that counted tables with a rule, which read as more than it was; the policy's `min_coverage` still uses the table and view count. The report has the same list, and `.validationroom/surface.json` keeps it.

`init` says what a scan of the app found before it drafts anything (added in 0.14.0): how many tables are closed to everyone but the server, have policies or are open; the views, callable functions, buckets and routes; and whether anything signs people in with Supabase. On a terminal the owner is asked whether that is right, and what they say is kept in `app.intent` and given to the models with the scan. Every sentence comes from discovery, none from a model.

Advisory findings that Supabase's linter marks as errors are listed by name in the terminal and in a "Worth a look" section of the report, rather than only counted (added in 0.13.0). They stay advisory: no model or linter sets an outcome.

The `app` fields other than `name` are declared by the owner and printed as declared; nothing checks them. `policy` decides whether a run passes for CI. The receipt records the evidence only; the policy result is recorded in the passport (§8a), outside the signed evidence.

## 7a. Modes (added in 0.17)

A project is in `supabase` mode when it has an `@supabase/*` package or a `supabase/` folder with a config or migrations, or when a Supabase URL is given. Otherwise it is in `app-only` mode, which needs only a `package.json`. A folder with neither still stops, with the existing message.

In app-only mode `doctor`, `init` and `verify` don't look for Docker or the Supabase CLI, and `start` says there is no database to start and exits 0. `verifyContract` is given none of the four Supabase settings (all four or none: a partial set is an error). It skips database discovery, seeding and teardown, builds the app model from source only (`api_routes` and `server_functions`; no tables, views or buckets) and gives probes the app HTTP client and one persona, `anon`. Where a plugin plans cases for test users as well as `anon`, the runner runs only the `anon` ones, because a case for a user that doesn't exist would error and stop a rule counting as held.

Rules that need a database are `not_applicable` with the reason "This app has no Supabase project." That covers `isolation`, `team_isolation`, `role_access`, `private`, `storage_private`, `protected_columns`, `route_isolation`, and a `check` or `journey` with a `supabase:` request. It is decided once in the runner, before any plugin runs, and never by a plugin. Rules that run: `route_auth`, `webhook_signature`, `client_secrets`, `tls`, and `check` rules on the app or on `serverfn:`. The contract's `min_coverage` isn't asked for, because there are no tables to cover.

The receipt records `"mode": "app-only"`, and the report says that no database tests were run. A Supabase run leaves `mode` out.

The contract's `app.users` is `one` or `many` and is optional. With `one`, an `isolation` or `route_isolation` rule is `not_applicable` with the reason "This app has one user, so there is nobody else's data to reach." The runner decides this once, before the mode check, in either mode. `init` asks "Does more than one person sign in to this app?" when the contract doesn't say, drafts no such rule for `one`, and writes the answer. `validationroom prompts` runs in app-only mode without any Supabase setting.

### Routes of an app that is not Next.js or TanStack Start (added in 0.17)

Routes are read from route files as before. For other apps, discovery also reads the calls a small Node server uses to declare a route: `app.get("/path", …)` and the same on a router, `fastify` or `server`, `app.all`, and a plain `http` server that compares `req.method` and the URL's path. It does this by pattern, from `src/`, `server/`, `api/`, `backend/` and the project folder's own files, with comments and run-time template strings skipped, and runs no code. Each route found this way has `confidence: "pattern"` in the app model. The list is a hint and may be incomplete: a router mounted under a prefix is listed by its own path, and a route built at run time is missed. `init` says so. From 0.17.2 it also reads a path matched by a regular expression (`path.match(/^\/api\/jobs\/([^/]+)$/)`): a group for one segment becomes `*`, an optional last group of fixed endings becomes a route each, and the methods are the ones tested beside the match (GET and POST when none is). A pattern that is not plainly a path is not read. In the terminal, a `route_auth` or `private_content` rule that held lists the routes it was tried on.

The contract's optional `routes:` block is the owner's word on top of that scan. `routes.public` lists routes (`"METHOD /path"`) a visitor who isn't signed in may use: they are taken out of every `route_auth` rule, and a rule left with no routes is `not_applicable`. `routes.private` lists routes only a signed-in user may use: any that no `route_auth`, `route_isolation`, `webhook_signature` or `private_content` rule names gets a `route_auth` rule of its own, `owner-listed-private-routes`, so a route the scan missed is still tested. The contract file isn't changed by this; the receipt lists the rules that ran.

In app-only mode `init` lists the routes it found and asks which of them a visitor who isn't signed in may use. With no terminal it writes a guess (every route that changes something, and every route under `/api`, unless its path is about signing in or checking the app is up) and says so. It writes the `routes:` block and a `route_auth` rule, `routes-need-sign-in`, for the private ones.

`route_auth` doesn't call a web page a bypass (plugin vr/next-route-auth 0.2.0). A 2xx answer that is an HTML document with none of the seed's markers in it is the same for everyone, because a single-page app answers every address with its shell and loads its data after sign-in. That result is `not_tested`, with the reason, and the owner is pointed to the API route the page calls or to a `private_content` rule.

From 0.21 (plugin vr/next-route-auth 0.3.0) `route_auth` fails only on a 2xx answer, or on a 404 for a row the run itself made, which shows the handler ran and only then failed to find it. A 401, a 403 or a redirect counts as refused. Any other answer, such as a 400, a 404 for a made-up id, a 405 or a 500, is `not_tested`, and the reason names the route and the status and says whether the rule's other routes refused.

From 0.17.1: the guess treats a path with a sign-in, session or health segment as public. In app-only mode `init` drops a drafted `route_auth` rule whose routes are all in the `routes:` block, so no route is tested twice. A route listed as public is not counted as a part of the app with no rule. A project folder with no routes of its own that holds apps in `apps/*`, `packages/*` or `services/*` gets a note naming the ones with routes; they are never merged into one list, because each may be a separate server.

## 8. The receipt

An in-toto Statement in a DSSE envelope, with predicate type `https://validationroom.com/spec/receipt/v0.1`.

```json
{
  "subject": { "repo": "github.com/acme/expenses", "commit": "9f2c…", "schema_hash": "sha256:…", "contract_hash": "sha256:…", "target": "local" },
  "run": { "id": "vr_01J…", "at": "2026-12-10T19:00:00Z", "runner": "github-actions", "duration_s": 142 },
  "independence": {
    "builder_vendor": "anthropic",
    "builder_vendor_source": "commit-trailers",
    "models": [
      { "vendor": "anthropic", "model": "…", "roles": ["rules", "hypotheses"] },
      { "vendor": "openai",    "model": "…", "roles": ["rules", "hypotheses"] },
      { "vendor": "google",    "model": "…", "roles": ["explain"] }
    ],
    "cross_vendor": true
  },
  "plugins": [{ "id": "vr/supabase-isolation", "version": "0.1.0", "digest": "sha256:…" }],
  "results": [
    { "rule": "expenses-owner-only", "outcome": "proven_fail",
      "detail": "Persona B read 3 of A's rows via select.", "evidence": "ev_7" },
    { "rule": "no-public-data", "outcome": "not_reproduced" },
    { "rule": "receipts-bucket", "outcome": "not_tested", "reason": "Bucket not found locally." }
  ],
  "summary": { "proven_fail": 1, "not_reproduced": 3, "advisory": 1, "not_tested": 1, "not_applicable": 0 },
  "valid_while": "subject.commit, schema_hash and contract_hash are unchanged",
  "expires_at": "2027-01-09T19:00:00Z",
  "spec_version": "0.1",
  "methodology": "vr-core/0.2",
  "app": { "name": "expenses-portal", "url": "https://expenses.acme.example", "owner": "Finance operations", "data": "personal" }
}
```

`methodology` names the versioned method the run followed. Each method version has a fixed statement of what a result shows and what it doesn't (`packages/core/src/verify/methodology.ts`), printed in every report, receipt page and passport.

**Signatures:**
- In CI: Sigstore keyless, with the GitHub OIDC identity proving the repo and workflow.
- Local runs: an unsigned receipt marked `"attestation": "local-unsigned"`. It is useful to the developer and can't be published.

## 8a. The passport

Every app has a passport: its identity (the repo, plus the declared `app` fields) and every run against it, newest last. Entries are appended and never rewritten, so a retest doesn't change an earlier result. Each entry holds the run id, commit, method, contract hash, the receipt's sha256, the summary, table coverage, whether it was signed, and the policy result.

- Locally: `.validationroom/passport.json`, shown by `validationroom passport` (or `/passport` in the session) with its current status: passing, failing, stale (the commit has changed) or expired (over 30 days).
- Publicly: `/p/<owner>/<repo>` on the website, built from the signed receipts in the public log, with a README badge at `/p/<owner>/<repo>/badge.svg`. The public page can't say more than the receipts behind it.

## 9. Plugin SDK and first-party plugins

```ts
export interface ProbePlugin {
  id: string;                      // "vr/supabase-isolation"
  version: string;
  handles: RuleType[];             // which contract rule types it can prove
  permissions: {                   // enforced by the runner
    targets: ("supabase-rest" | "supabase-storage" | "app-http")[];
    needsServiceRole: boolean;     // seeding only, local only
  };
  plan(rule: Rule, model: AppModel, hypotheses: Hypothesis[]): ProbeCase[];
  run(c: ProbeCase, ctx: ProbeContext): Promise<ProbeObservation>; // ctx gives persona clients only
  judge(rule: Rule, obs: ProbeObservation[]): RuleResult;          // pure, deterministic
}
export interface AdvisoryPlugin { id: string; version: string; analyse(model: AppModel): Advisory[]; } // can only produce "advisory"
```

The runner gives plugins pre-authenticated persona clients and a scoped HTTP client. Plugins never receive raw keys and can't reach hosts outside the declared targets.

| Plugin | Proves |
|---|---|
| `vr/supabase-isolation` | `isolation`, `role_access`: cross-persona select, insert, update and delete through PostgREST |
| `vr/supabase-teams` | `team_isolation`: two test users in a team each, one team's rows against the other, and whether someone can let themselves in (in the supabase-isolation package; added in 0.24.0) |
| `vr/supabase-anon` | `private`: what the anon key can read, and with `signed_in: true` what signed-in test users can read |
| `vr/supabase-storage` | `storage_private`: cross-persona and anonymous object access |
| `vr/next-route-auth` | `route_auth`: API routes called as anon and as each persona |
| `vr/supabase-protected-columns` | `protected_columns`: a test user tries to change columns such as role, plan, price or credits on their own row |
| `vr/next-route-isolation` | `route_isolation`: a route that takes a row id, called by test user B with A's id |
| `vr/checks` | `check`: checks written in YAML, on the app, on Supabase's REST API or on a TanStack Start server function (built into the CLI) |
| `vr/journeys` | `journey`: checks in several steps, as one or more test users, with values carried between steps (built into the CLI; added in 0.8.0) |
| `vr/tls` | `tls`: TLS 1.3, no TLS 1.0 or 1.1, and post-quantum key exchange on a public HTTPS address, with passive handshakes only (built into the CLI) |
| `vr/ownership` | `ownership`: in an app with its own sign-in, a record one signed-in user makes can't be read, changed or deleted by another (in the next-route-auth package) |
| `vr/private-content` | `private_content`: a page or route doesn't show text you list as private to a visitor who isn't signed in (in `@validationroom/plugin-next-route-auth`) |
| `vr/webhook-signature` | `webhook_signature`: webhook routes refuse unsigned and wrongly signed requests (in `@validationroom/plugin-next-route-auth`) |
| `vr/client-secrets` | `client_secrets`: no secret key in the browser bundle, browser code or the scripts the running app serves, read from the app's files and its loopback address on this machine (built into the CLI) |
| `vr/splinter` (advisory) | Wraps Supabase's open-source splinter lints. Outputs `advisory` only. |

**Plugin versions:** each plugin has its own version, separate from the npm package version, and a receipt records it. It changes when what the plugin tests or how it judges changes, so two receipts with the same plugin version were judged the same way. A plugin at 0.1.0 hasn't changed since it was first published.

**Registry:** served at `validationroom.com/api/registry` and shown at `/plugins` ("What it tests"), from `apps/web/lib/registry.ts`. A test keeps it the same as the plugins the CLI runs. Each entry lists the npm package, version and declared permissions. The CLI runs only these. It can't load a plugin from outside, so a new one is added by a pull request.

## 10. Independence rule

1. **Detect the builder vendor** from commit trailers (e.g. `Co-Authored-By: Claude`), agent files (`CLAUDE.md`, `.cursor/`, `AGENTS.md`, `.lovable`) or an explicit `builder:` field in the contract. If unknown, record it as `unknown`.
2. **Configured models:** at least 2 vendors. At least 1 must differ from the builder vendor, or the run still completes but is marked `"cross_vendor": false`.
3. **Every model's role** is recorded in the receipt.
4. **Models only ever produce:** rules (which a human confirms), hypotheses (which must map to probes) and explanations. Never outcomes.

## 11. Architecture

```
github.com/reynolds-uk/validationroom   (pnpm monorepo, TypeScript, Apache-2.0)
├── spec/                 JSON Schemas: contract, app-model, receipt, plugin manifest + docs
├── packages/core         pipeline (discover → teardown), judge, caching, cost log
├── packages/ai           AI SDK + AI Gateway wrapper; vendor roles; prompt caching
├── packages/cli          `validationroom` binary
├── packages/mcp          MCP server (stdio; streamable HTTP later)
├── packages/sign         DSSE/in-toto build + Sigstore sign/verify
├── plugins/*             the 5 first-party plugins
├── action/               GitHub Action
├── fixtures/             the test-app suite (§13)
└── apps/web              Next.js on Vercel: docs, /r/[id], /api/log, /api/verify, /api/registry
```

**Hosted footprint (Vercel + Supabase, smallest tiers):**
- `apps/web` on Vercel with production-only builds.
- A Supabase Postgres table `receipts`: id, subject fields, receipt JSON, `prev_hash`, `entry_hash`, created_at. It is **append-only**: inserts go through one API route, and RLS blocks update and delete.
- `/api/log` (POST) accepts only Sigstore-signed receipts whose OIDC identity matches the subject repo.
- `/api/verify` (GET) checks a receipt and its inclusion.
- Pages read only their own rows and columns, through a cache that publishing a receipt clears. The hash chain is checked in blocks of 25: a full block is read again once a day and the last one when the log grows, and results say when the chain was last checked. Expiry is worked out on each visit.
- The log head hash is published daily, after reading the whole log. *(This is the one scheduled job, at most once a day.)*
- No model calls run server-side.

## 12. Security model

| Risk | Control |
|---|---|
| Testing systems you don't own | Active probes are local only: the runner refuses any non-loopback Supabase or app URL. The one remote contact is passive TLS handshakes (§3.5), which send no request. The website's checker connects only to public addresses on port 443. |
| Real data exposure | Fresh local DB plus seeded synthetic data only. Bodies are redacted, and models get schema and fingerprints only. |
| Malicious plugin | Manifest permissions are enforced. Persona clients are scoped, there's no raw key access, and digests are pinned. Only first-party plugins are installed by default. |
| Secret leakage | No secrets in receipts or reports. The local service-role key is used for seeding only and is never passed to plugins or models. The `client_secrets` rule reads the app's files on this machine and records the kind of key, the file and the line, never the key. |
| Forged receipts | Sigstore identity is bound to repo + workflow. The log rejects mismatches. The hash chain plus the published head makes tampering evident. |
| Log spam | Signed receipts only, with rate limits per repo and per IP. |
| Over-claiming | No "secure" language anywhere. Every receipt shows its scope, its `not_tested` items and its validity condition. |

## 13. Definition of done (acceptance criteria)

1. **Accuracy.** There is a fixture suite of 8 apps: 4 with seeded flaws (isolation broken, anon read, storage open, unauthenticated route) and 4 fixed twins. Required result: **100% of seeded flaws reported as `proven_fail`, and 0 `proven_fail` on the fixed twins.**
2. **Onboarding.** Going from an existing Next.js + Supabase repo to a first receipt takes **≤ 3 commands and ≤ 10 minutes**, with no ValidationRoom account.
3. **Agent flow.** Claude Code, using only the MCP server, can init, confirm rules with the human, verify, fix a seeded flaw and re-verify to `not_reproduced`.
4. **Independence.** A run works with any 2 of Anthropic, OpenAI and Google keys, and the receipt correctly records `cross_vendor`.
5. **Verification.** `validationroom check` validates a published CI receipt offline (signature) and online (log inclusion), and flags it stale after a new commit.
6. **Performance and cost.** On the fixtures: a verify finishes in under 5 minutes in GitHub Actions; a cached re-verify makes ≤ 1 model call; model cost per run is logged, with a target of under $0.10.
7. **Extensibility.** A new plugin can be built from the SDK docs alone: `examples/plugin-hello` is one. (Changed in December 2026. This used to ask for third-party plugins in the registry, and the CLI has no way to load one.)
8. **Docs.** The site has a quickstart, the spec, the plugin guide and the threat model.

## 14. Traction metrics (public, from the log)

- Receipts published
- Distinct repos
- Repos re-verified across 2 or more commits (retention)
- **Rules moving from `proven_fail` to `not_reproduced`**, i.e. issues fixed (value delivered)
- Third-party plugins
- npm downloads of the CLI and MCP packages

## 15. Build plan

| Milestone | Deliverable |
|---|---|
| M1 | Spec schemas (contract, app-model, receipt, manifest) and the fixture suite |
| M2 | Discover + seed + teardown against local Supabase |
| M3 | The 4 probe plugins + judge. Fixture accuracy passes **with a hand-written contract** (no AI yet) |
| M4 | Multi-vendor rules, hypotheses and explain via AI Gateway, with caching and cost logging |
| M5 | Receipt + Sigstore signing + GitHub Action |
| M6 | `apps/web`: log, verify page, registry, docs |
| M7 | MCP server and the agent-flow acceptance test |
| M8 | Splinter advisory plugin, example third-party plugin, launch |

M3 is the critical gate. If deterministic probes can't hit 100% and 0 on the fixtures with a contract written by hand, nothing else matters.

## 16. Decisions taken

- Name: npm package `validationroom`; the repo is `reynolds-uk/validationroom`.
- Licence: Apache-2.0 for code. The spec is published openly. The licence doesn't cover the name "ValidationRoom".
- Language: TypeScript throughout.
- First stack: Next.js + Supabase only. Widened in 0.17 to JavaScript and TypeScript web apps on the machine, with the database tests kept for Supabase apps.
- Active testing is local-only. Remote, preview and hosted testing waits for legal review. Passive TLS handshakes are the one exception (§3.5, decided 11th December 2026).
- No accounts. Identity = repo (via the Sigstore OIDC identity).
- The public log is opt-in (`publish`) and only from main in CI.

## 17. Website

`apps/web` follows `docs/design/website-brief.md`: a minimal, Vercel-like aesthetic with ValidationRoom's own identity. Pages: home, docs, spec, trust, accuracy, plugins, legal, the encryption check (`/pqc`), the receipt checker (`/verify`), receipts (`/r/[id]`) and passports (`/p/[owner]/[repo]`).

## 18. Later (not built)

The near-term queue is `ROADMAP.md`. Beyond it:

- **After solicitor review and insurance:** hosted runner (Vercel Sandbox, egress allowlisted), an engine-enforced authorisation flow (identity, authority, scoped consent, withdrawal, audit trail), a provider policy registry (block when uncertain), domain-challenge authorisation, testing Vercel previews (Pro/Enterprise only), Vercel Marketplace integration with blocking Deployment Checks.
- `/.well-known/validationroom.json` linking a declared domain to its passport, and an agent-facing lookup API. (The live status badge exists: §8a.)
- **Later:** more backends, journeys that check features work rather than that a rule holds, MCP servers and APIs as targets, a foundation for the spec.
