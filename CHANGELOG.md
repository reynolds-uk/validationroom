# Changelog

Each version is on npm as `validationroom`, with the matching `@validationroom/*` packages. From 0.7.1, each version also has a GitHub release with the package tarballs and a Sigstore-signed provenance statement.

## 0.27.0

- On a Supabase app, `map` now finds out who can change your tables, as well as who can read them. It tries to add, change and delete a test row in each table, as a visitor and as a different signed-in user, in your local database. Every try is undone. A list of products that anybody can read, and anybody can reprice, used to look fine.
- It finds an update policy that lets a user take somebody else's row by putting their own id on it.
- Everything one caller can do to a table is on one line, in the terminal and in the pull request comment.
- **This can turn a green check red.** A map saved by an older version has no answer about changes, so what is open shows as "not asked about until now". Run `npx validationroom map` once, tick what is meant to be open and commit the file.
- The docs said that rules test whether a stranger can change something. The rules drafted for a Supabase table didn't. The map does now, and the docs say which does what.
- A new page, [How to test Supabase Row Level Security](https://validationroom.com/docs/test-rls), shows how to do it in SQL.

## 0.26.4

- The GitHub check no longer passes when it couldn't check the saved map. It said "nothing was tested" and went green. It now fails and says why.
- The GitHub check no longer passes when something on the saved map is open and nobody has agreed to it. `map` already failed on that, and the comment left it out. It now lists those ways in apart from what opened up, and fails until somebody ticks or closes them. **This can turn a green check red.** To put it right, run `npx validationroom map`, tick what is meant to be open and commit the file.
- The GitHub Action can check two apps in one job. The second was mixed up with the first one's results, and the job failed when it uploaded them. With `app-dir` set, the uploaded files have the folder's name on the end.
- A pull request comment says how each thing was found, and no longer says that every result came from a request.
- A receipt page says "Replaced" when there is a newer receipt, where part of it still said "Current". Outcomes are in plain words.
- `setup --remove` deletes a Cursor or Codex hooks file that held nothing but ValidationRoom's hooks, where it used to leave an empty one.

## 0.26.3

- `map` no longer says that an OpenAPI document such as `/openapi.json` "gives more than before" each time the API gains a route. It still says when one opens up.
- ValidationRoom is a personal project by David Reynolds, and the site, the plugin and the documents now say so.

## 0.26.2

- When you press Enter with nothing ticked, `map` and `setup` ask whether you meant to, and go back to the list. It used to take that as your answer and print instructions for closing everything, including things that should be open.
- Addresses that other programs read before anybody signs in, such as `/.well-known/`, `robots.txt` and `sitemap.xml`, are marked "usually public" in the list. Your AI is told to ask you before closing one.

## 0.26.1

- Routes in Express, Hono, Fastify and Koa apps are now listed at the address they answer at. A router kept in a file of its own used to be listed without the prefix it was mounted under, so the map asked for the wrong address and said it couldn't tell. Routers with any name are read, and so are Fastify's autoload folders, `.tsx` files, and server code outside `src`, `server`, `api` and `backend`.
- We found this by running `setup` on one of our own apps, a Hono server, where `map` had said there were no routes. It now finds 74 to ask for. We also compared the list with the code of six public projects laid out in different ways.
- The app's port is read from the file its `dev` script runs, as in `process.env.PORT ?? 4173`.

## 0.26.0

- `npx validationroom setup` does everything that has to be done once. It makes the first map, asks what is meant to be open, asks which coding agents you use, and turns the check on in each one, so nobody has to remember to run it. `setup --remove` takes it out again. In the session it is `/setup`.
- A check can start your app when it isn't running, ask it and stop it again, if you say it may. The answer is kept on your machine, not in the project, and only for the start script you agreed to.
- An app that prints only a port, or nothing at all, is now found when ValidationRoom starts it. It used to need an address in what the app prints.
- The line shown when nothing opened up now names anything that was open before and that nobody has agreed to.
- Pressing Ctrl-C while ValidationRoom is running your app now stops the app too.
- The homepage starts with why this matters and is much shorter. The recording and the full list of questions have their own pages in the docs.

## 0.25.1

- ValidationRoom no longer calls itself a developer preview. It is live and free to use. Before 1.0 a command or a file it writes may still change, and this page will say so.
- A source file made up mostly of comments could keep a run waiting for a very long time. It no longer does.
- `start` keeps its working copy in a folder only you can open, and stops if somebody else on a shared computer made that folder first.
- Files are measured and read in one go, and a pipe in the project is skipped.

## 0.25.0

- `npx validationroom demo` shows it working before you try it on anything of yours. It runs a small notes app in a temporary folder, takes its sign-in check out, says what a stranger can now reach, and puts the check back. It takes a few seconds and needs no app, account or AI key. In the session it is `/demo`.
- The words to give your AI are split into shorter lines, so they no longer break in the middle of a word in a narrow terminal.
- Running `map` outside an app's folder now mentions the demo.

## 0.24.1

- Routes and pages are now read from SvelteKit, Nuxt, React Router, Remix, Astro and NestJS. On those, `map` used to say that it found nothing to ask for.
- An app that only listens on `::1`, as Nuxt's own server does, is found on port 3000.
- Test rows fit more tables. When a check constraint turns a value down, a slug, a phone number, a web address or a code is tried in its place. Tables for organisations nearly always have such a column.
- A rule about a table its own users can't read is now settled by what the database answers, where it used to be reported as not tested. That includes tables whose policies call a function signed-in users may not use.
- Foreign keys over several columns are read column by column, so tables tied to their team that way get test rows.
- A new test makes an app with each framework's own starter and runs the map on it.
- On the public apps we try it on, 20 rules couldn't be tested, where 0.24.0 left 50.
- `vr/supabase-isolation` is 0.4.1.

## 0.24.0

One team or company against another, and the check running by itself in Cursor and Codex.

- `team_isolation` is a new rule for Supabase apps where people belong to an organisation, company or workspace. Two test users are put in a team each, and each tries to read, change, delete and add to the other team's rows. On the table of members it also tries to get in, by adding itself or by moving its own membership.
- `init` drafts these rules, with no AI key, when it finds a team table and a table that ties users to it. In such an app it no longer drafts "each user can only see their own" for rows that teammates share.
- A table the app gives signed-in users no right to now counts as held. It used to be reported as not tested, and was the commonest reason a rule couldn't be tested on the 25 real apps.
- Adding a row in someone else's name is now caught when the person adding it can't read it back. It used to be reported as held.
- A write the database refused for its value, and not for who sent it, is reported as not tested. It used to be reported as held.
- An admin who may see everybody's rows or files no longer makes the rules about ordinary users fail. The admin test user was being sent in as one of them.
- When a test gets through and changes something, the run's rows are put back before the next test.
- `init` no longer lists a webhook route as one that needs sign-in. A service sends it, and it has a rule of its own about signatures.
- Policies that call the app's own function, such as `is_org_member(...)`, are no longer read as open to everyone when rules are drafted.
- `npx validationroom hooks cursor` and `hooks codex` have those agents run the check by themselves after a change, as the Claude Code plugin does. They are built from each company's documentation, and we haven't yet run a live session in either.
- `vr/supabase-isolation` is 0.4.0, `vr/supabase-storage` is 0.2.0 and `vr/supabase-teams` is new, at 0.1.0.

## 0.23.3

- `map` says when a route you marked open on purpose starts giving new fields, such as an email address added to a public list. It is a warning and doesn't fail the check. The saved map keeps the field names of those routes, never a value; run `npx validationroom map` once to add them to a map you already have.
- The title of the pull request comment counts what couldn't be told either way and what wasn't tested. With anything unclear it says "no new way in found" in place of "nothing opened up". A way in the map had an answer for, and this run didn't, is named.
- The passport and public receipts say that the request that got through is left out, and that the access map isn't part of a receipt.
- `/api/stats` no longer counts our own example plugin as somebody else's, and counts the repositories that aren't ours.
- Updates `minimatch`, which had [a published flaw](https://osv.dev/GHSA-p9q2-3w37-w9wr) that a very long pattern could use to stall it.

## 0.23.2

- The comment on a pull request is easier to read. The title says how many ways in opened up, each one says what a stranger gets back, and the words for your coding agent are there even when the app has no rules.
- The words for a coding agent no longer end with a table from the report. `vr_get_fix_prompts` had the same fault.
- [An example pull request](https://github.com/reynolds-uk/validationroom/pull/48) shows the check failing on a route that lost its sign-in check.
- The homepage is rebuilt round that pull request and real output, in place of made-up examples. The site follows your light or dark setting.

## 0.23.1

Made for any coding agent.

- `map --check` and `map --json` never ask what is meant to be open. Some coding agents run commands in a real terminal, so the question could reach the agent when it is the owner's to answer.
- The prompt for closing a route ends with `map --check`, which leaves the saved map alone.
- After the first map, the terminal says where to find the setup for your coding agent.
- [With any coding agent](https://validationroom.com/docs/agents) replaces the page on Cursor and others: one paragraph for `AGENTS.md`, and MCP settings for Cursor, Codex, Copilot, Gemini CLI, Windsurf, OpenCode and Claude Code. The README and site no longer assume Claude Code.
- The homepage is redrawn round the access map. It said 39 untested rules were on top of the 395 tested, and they are part of them.
- The threat model, assurance case, architecture page and release guide now cover the map, the Claude Code plugin and publishing from CI.

## 0.23.0

Two users on apps with their own sign-in, and a pull request comment that leads with what opened up.

- `init` drafts the test of one signed-in user against another on an app with no Supabase. It reads how people sign in, which routes make and read a record, and what a record needs, then asks you before adding each rule. It knows Better Auth and routes named for signing up and in. We test it against an app that uses Better Auth on every change.
- Sessions kept in a token work, as well as cookies.
- You can supply two test accounts, or two sessions, for apps where made-up users can't sign in: a confirmed email, Google, a magic link or a hosted service. They are read from your settings and never written down.
- `ownership` rules (plugin 0.2.0) find a new record's id by themselves in most answers.
- `vr_propose_rules` takes `ownership` rules and how to sign in, so a coding agent can suggest both.
- The GitHub Action checks the access map, with or without a contract. It keeps one comment on each pull request, led by what opened up, then anything the pull request itself marks as meant to be open, then rules that broke. **The job now also fails when something is open that nobody has agreed to**, once you commit a map.
- The Claude Code plugin notices when the app is still running the old code, asks Claude to restart it and doesn't report a pass. It also notices when another project's app is answering on that port.
- After the form that asks which routes are meant to be open, the coding agent is told what you answered. It was told nothing before, so an agent could say that no form had appeared.
- Plain Node servers: a method tested inside the block for a path is found, such as `DELETE` inside `if (path === "/api/session")`. It was missing from the list of what the map didn't ask.
- The trust page said ValidationRoom never reads rows that were already there. Since 0.21 the map asks your local app's own routes, which can answer with data in your local copy. It keeps no value. The page now says so.
- The homepage, README and docs are rewritten around the map, with a page on how this sits beside other tools.

## 0.22.0

A Claude Code plugin that checks your app while Claude changes it.

- When Claude finishes a turn that changed server code, sign-in, migrations or access rules, the plugin asks your running app who can reach what. If something opened up, Claude is told the request that got through before it finishes. It stops Claude at most twice in a turn. If it couldn't test a change, it says so.
- `/validationroom:map` makes the map from inside Claude Code, and `/validationroom:rules` suggests rules and tests them.
- New MCP tool `vr_map`. When the agent's app can show a form, you're asked there which routes are meant to be open, and the agent isn't.
- New MCP tool `vr_propose_rules`. Your coding agent suggests the rules, you agree each one, and requests decide the results. No AI key is needed.
- Fix prompts no longer need an AI key. They are built from the request that got through.
- The app's address is found from the last run, the port in your project's script, `.env` or Vite settings, or port 3000. `map`, `verify` and `doctor` all use it.
- `map --json` always prints JSON, with the reason when nothing was asked and what to change when something is open.
- With `app_dir` set, the MCP tools read and write the rules file in that folder. They used the server's own folder before.
- The MCP setup no longer lists Supabase settings to paste in. They are read from local Supabase.

## 0.21.0

Not published on its own. Its changes came out with 0.22.0.

See who can reach what in your app with one command. It needs no rules, no AI key and no account.

- New `validationroom map` (`/map` in the session). It asks your running app for every `GET` route and page it finds, as a stranger, and shows which answered. On a Supabase app it also asks for a test user's row in each table, as a visitor and as another user. It shows the names of the fields that came back and never their values.
- You say which open routes are meant to be open. The answer is saved in `validationroom.map.json`, which is made to be committed. Later runs say what opened up, and something that opened stays reported until a person says it should be open.
- If the app isn't running, it offers to start it with the app's own script, and stops it afterwards.
- It prints a prompt for your coding agent, built from the requests that got through. No model writes it.
- A session in an app with no map yet offers to make one first. `init` uses the map's answers for its guess at which routes are public.
- `--check` leaves the file alone and `--json` prints the result for a script.
- `route_auth` (plugin 0.3.0) no longer reports a redirect to the sign-in page, a 404 for a made-up id, or a complaint about the input as a proven failure. A redirect holds. The others are not tested, and the reason names each route. An unexpected 405 is now not tested, where it used to hold.

**Update to this version if you use ValidationRoom on an app without Supabase:**

- **A run could reach a hosted database.** The app is local, but the data it uses may not be. A guard is meant to send the app nothing when its settings point at a hosted database. It only looked for this when the contract held some types of rule. It missed `ownership`, `webhook_signature`, `private_content`, and a contract with only a `routes:` block, which is what `init` writes for most apps without Supabase. On such an app, with a hosted database in its settings, a run could send POST requests or make test users and records there. The guard now looks at the settings alone and covers every request, including sign-up. A test runs each type of rule against a server that counts its requests.
- The guard knew only Supabase and Postgres settings, by name. It now recognises MongoDB, MySQL, Redis, Turso, Convex, Firebase, SQL Server and others by their address, and reads a server folder's settings, the repository's own, and the environment.
- For a plain Node server, which reads only `.env`, a local address in `.env.development.local` no longer hides a hosted one in `.env`.
- The GitHub Action told `verify` that every app used local data. It now says so only for a Supabase app, which it starts with the local values. The new `app-uses-local-data` input says it for others.
- An SQLite address such as `file:./dev.db` is no longer taken for a hosted database.
- `--app-uses-local-data` replaces `--app-uses-local-supabase`, which still works.
- `hono`, which the MCP library brings in, is updated for GHSA-fchq-xxfc-3c5m.
- The docs page on how it works said the test users are always removed. On an app with its own sign-in they stay.

## 0.20.1

- After a run that needed no AI model, the "AI:" line could still read "One AI model, from Anthropic" when that key is refused. At a terminal the run now asks, and says which provider refused its key, as the setup screen does.
- The setup screen's advice for a refused key no longer says the same thing twice.

## 0.20.0

The version to try. Since 0.16 the tool has gone from Supabase apps only to any web app on your machine (0.17), a failed run that blocks a release (0.18), two signed-in users through an app's own sign-in (0.19), and a session that says which AI chose the tests and is picked through with the arrow keys (0.19.1 to 0.19.4). This release changes no behaviour.

- The site, FAQ and trust page no longer say that everything the tool makes is deleted at the end. That is true on a Supabase app. On an app with its own sign-in, the two made-up users stay in your local copy, and the pages now say so.
- The FAQ names Google's free tier beside the OpenRouter and OpenCode Zen free models, as the docs do.
- `pnpm usage` prints what is known about use, for maintainers: npm downloads, GitHub stars, visitors and clones, first-run reports, and the repos in the public log. ValidationRoom itself sends nothing home, so these are the only signals there are.

## 0.19.4

- The setup screen asks each AI provider whether it accepts its key, when a person is at the terminal. A refused key is named and isn't counted as a model. Before, the screen could read "2 AI vendors" with a key that didn't work. Not done in CI or when output is piped.
- `/passport` history marks a run that met the policy with rules not tested with an amber `!`, not a green tick.

## 0.19.3

The session is easier to use at a terminal.

- Lists are picked from with the arrow keys: up and down to move, Enter to choose, Esc to leave. A number still picks that line. This covers `/connect`, `/repos`, `/start` and the questions `init` asks, where the list starts on the usual answer. A long list scrolls. Piped input still gets the numbered list.
- `/connect` can be left. Esc at the list or at the key prompt changes nothing, and so does Enter with nothing typed.
- `/connect` no longer saves whatever was typed. Something too short to be a key, or with a space in it, is turned away. A key that looks right is checked with Anthropic, OpenAI, Google or OpenRouter before it is saved, with a request that reads nothing and costs nothing, and a key the provider refuses isn't saved. If the provider can't be reached, the key is saved as before.
- New `/disconnect` removes a saved key.
- `/connect` shows which providers already have a saved key and where to make one, and the line after it counts every saved key. Before, it counted only the one just added.

## 0.19.2

Fixes from a real run of 0.19.1.

- When a vendor refuses a saved key, the run says so: which vendor, and to replace the key with `/connect`. The "AI:" line then says a key was refused. Before, it still read "One AI model, from Anthropic".
- The AI that built the app is also looked for at the top of the git repository, not only in the folder the app is in.
- A run that passes its policy with rules not tested says "Policy: passed, with 1 rule not tested", in amber, so it isn't read as a clean pass.
- The setup screen and the "not tested" reason no longer say `npm run dev` for an app with no such script. They name the app's own start command, or none, and say to set `APP_URL` for another port.
- The advice after `/connect` no longer tells you to run validationroom and type `/connect`.

## 0.19.1

- The tool now says, in one line, who chose what to test: no AI model, one model from the vendor that built the app, one model from another vendor, or two or more vendors that check each other's rules. The setup screen, `init`, `verify`, `/models` and `/connect` all use the same words. One model from the builder's own vendor is a warning, with how to add a second. It never stops a run.
- The setup screen counts vendors the way a run does, so a Vercel AI Gateway key shows as the three vendors it covers.
- New docs page, "A second AI checks the first": what the models do, how the builder is worked out, the providers with free models and what a free tier may keep.

## 0.19.0

- Two signed-in test users on an app with its own sign-in and no Supabase. The contract has an optional `auth:` block (`sign_in`, and optionally `sign_up`, `fields`, `extra`). In an app-only run with an `auth:` block and an `ownership` rule, two made-up users are signed up and in through the app, and the cookies it sets are kept in memory for the run. Passwords and cookies are never written anywhere.
- New rule type `ownership` (plugin vr/ownership 0.1.0, in the next-route-auth package): one user makes a record whose body holds a marker, and a second tries to read, change and delete it. The rule fails when the second user sees the marker, or the first afterwards finds the record changed or gone. It is `not_tested`, with the reason, when the first user can't make or read back a record, when there is no `auth:` block, and when sign-in needs a confirmed email or a captcha or sets no cookie. It is `not_applicable` on a Supabase app and in an app with one user.
- `init` points out routes that look like records a user owns (`POST /notes` beside `GET /notes/*`) and says how to add the two. It drafts no ownership rule by itself.
- A new fixture, `fixtures/app-auth`, with its own sign-in, runs in CI as written and with the owner check forgotten on a read and on a delete, and with sign-in asking for a confirmed email.
- Not in this release: sessions kept in a token, and runs against Better Auth, Auth.js or Clerk apps. The made-up users are left in the local app's data.

## 0.18.0

- The GitHub Action runs on an app with no Supabase project. It looks for a `supabase/` folder or an `@supabase/` package, and without either it skips the database steps and does an app-only run. Before, the job failed at the Supabase steps.
- The Action writes the counts to the job summary (failed, held, not tested, not applicable) and says whether the database was tested or the run was app-only.
- New command `validationroom export`: writes the last receipt as an in-toto statement about the git commit, with the test-result predicate (v0.1), to `.validationroom/receipt.intoto.json`. `not_applicable` rules and advisory notes are in none of its lists. It is not signed by this command. The Action writes it and uploads it with the receipt.
- A run says so when the contract has changed since the last run in the local passport.
- New guide, `docs/vercel.md`, and example, `examples/release-gate`: a workflow that gives each commit a check called ValidationRoom, which GitHub can require before a merge and Vercel can require before a production build reaches your domain. CI runs the example both ways, passing and with the flaw planted.
- In a terminal session, a key pressed before a question is on the screen is no longer taken as its answer. Before, an early Enter answered a question that was never shown.

## 0.17.2

- The route reader now reads a path matched by a regular expression, the usual way a small Node server takes an id from the address (`path.match(/^\/api\/jobs\/([^/]+)$/)`). The id becomes `*`, an optional ending such as `(\/undo|\/history)?` becomes its own route, and the method comes from the test beside the match. A pattern that isn't plainly a path is left alone.
- A `route_auth` or `private_content` rule that held now lists the routes it was tried on, so "held" says what it covers.
- In a session, a note is said once, not again on every command.
- Website: the homepage says why this goes wrong before how the tool works, shows the totals from the 25 real apps, and marks each group of checks as for any app or for Supabase apps.

## 0.17.1

Fixes from the first run on a real app with no Supabase.

- The guess at public routes now treats a session route (`/api/session`) as public, as it does a sign-in route. Before, the route a page calls to ask "am I signed in?" was reported as a failure.
- In an app with no Supabase, a drafted `route_auth` rule is dropped when the `routes:` block already covers its routes. Before, each private route was tested twice and the report had lines that said the same thing.
- A route listed as public in `routes:` is no longer counted as a part of the app with no rule. The line reads "4 of 4 have a rule; 2 listed as public, so they aren't tested".
- "Found N routes by reading the code" counts one for each method of each path, as the list above it does.
- In an app with no Supabase the key rule reads "No secret key is written into the code or reaches the browser." It no longer names a Supabase key.
- "Start your app" names the app's own command, read from package.json (`npm run dev`, else `npm start`), and names none when it has neither.
- In a project that holds several apps (`apps/server`, `apps/web`), `init`, `verify` and the setup screen say which folders inside have routes and to run ValidationRoom there. The routes are not merged, because each app may be a separate server.
- In a folder that isn't an app, the setup screen no longer shows a Docker line, and `init` and `verify` say the folder isn't an app instead of "No Supabase project was found".
- A question that already says what Enter does is no longer followed by "(press Enter to skip)".
- Release: the `validationroom` package is published to npm after every package it needs, so an install can't fail part-way through a release.

## 0.17.0

- ValidationRoom now says which scripts it read. The `client_secrets` rule (plugin vr/client-secrets 0.3.0) also fetches the front page of the running app and up to 40 scripts it points to on the same address (5 MB each at most), and looks for secret keys in them. A key found there is reported as "a served script". If the app isn't running, the detail says the scripts weren't read; a run with no findings is still `not_reproduced`, with that note.
- The contract has an optional `app.users: one | many`. With `one`, rules about one user reaching another's data (`isolation` and `route_isolation`) are `not_applicable` with "This app has one user, so there is nobody else's data to reach." `init` asks "Does more than one person sign in to this app?" and writes the answer.
- `validationroom prompts` works on an app with no Supabase settings.
- The terminal note for an app that isn't Next.js or TanStack Start now says routes are read by pattern and may be incomplete.
- The website says in its first line that it works on any web app on your machine and goes deeper on Supabase, shows a second terminal example for an app with no database, and has a new FAQ entry for apps with one user.
- `init` reads the routes of a plain Node server, by pattern, from the calls that declare them (`app.get("/path", …)` and the same on a router, Fastify's `fastify`, `app.all`, and an `http` server that compares the method and the path). Each route found this way is marked as a pattern match, and `init` says the list may be incomplete.
- The contract has an optional `routes:` block, where you say which routes a visitor who isn't signed in may use (`public`) and which only a signed-in user may use (`private`). A public route is never tested as one that must refuse a visitor. A private route that no rule names is tested with a `route_auth` rule of its own.
- In an app with no Supabase project, `init` lists the routes it found, asks which of them a visitor may use, and writes the `routes:` block and a `route_auth` rule. With no terminal it writes a guess and says so.
- A new rule, `private_content`: a page or route must not show text you list as private to a visitor who isn't signed in. Plugin vr/private-content 0.1.0, in `@validationroom/plugin-next-route-auth`. The page is never kept; the report says which entry in your list was found.
- `route_auth` no longer calls a web page a bypass. An HTML page with none of the seed's markers answers everyone the same, because a single-page app loads its data after sign-in, so it is reported as not tested, with the reason. A route with a dynamic segment is called with a made-up id when there are no test users. Plugin vr/next-route-auth 0.2.0.
- With no Supabase project the report and terminal say "Tables: reached through the app only."
- ValidationRoom runs on an app with no Supabase project. `doctor`, `init` and `verify` no longer stop on one. They skip Docker, the Supabase CLI and the database, and test the app's own routes: route rules, webhook routes, secret keys in the code and the bundle, the encryption check, and checks you write yourself. Rules that need a database come back `not_applicable` with the reason "This app has no Supabase project."
- The receipt has a `mode` field. It reads `app-only` on a run with no Supabase project, and the report says no database tests were run. A Supabase run leaves it out.
- `start` on an app with no Supabase says there is no database to start and exits 0.
- In the session, a mistyped command suggests the nearest one, and `/validate`, `/test`, `/check` and `/run` suggest `/verify`.
- The welcome text, the MCP server's instructions and the setup messages no longer say Supabase is required.

## 0.16.0

- A check can call a TanStack Start server function, which newer Lovable apps use: `GET serverfn:<name>` as `anon` with `fail_if: { status: 2xx }`. It reads the function's address from the app's dev server and calls it with no input. A function that throws an error, or answers 404, 405 or 5xx, is reported as not tested, because that doesn't show whether it checks who is calling. `init` doesn't draft these checks.
- Fixed: a check that called a database function (`supabase:/rest/v1/rpc/<name>`) sent a path PostgREST didn't recognise, so the function was never reached and a check with `fail_if: { status: 2xx }` was reported as held. If you added such a check on 0.14.2 or 0.15.0, run it again.
- Corrected: edge functions can't be called from a check. 0.14.2 said they could; such a check was reported as not tested. They are listed as not testable yet.
- The report has a "No rule covers" section: each table, view, function, bucket and route that was found and has no rule, with why that matters and how to test it. The terminal says how many there are. These are notes and never fail a run; `min_coverage` is still the setting that does.

## 0.15.0

- Discovery reads TanStack Start server functions (`createServerFn`), which newer Lovable apps use. They appear in the ways-in list and in what `init` says it found, marked as not testable yet.
- Setup advice fits the machine: Docker that is installed but stopped is told apart from Docker that is missing, and the install commands for Docker and the Supabase CLI are the ones for macOS, Windows or Linux.
- On a person's first three runs at a terminal, `verify` ends with a link to a short form for saying what went wrong or was confusing. Nothing is sent unless they open it, and it never shows in CI.

## 0.14.2

- The ways-in list says how to test database functions and edge functions (a check of your own that calls one) and counts them as tested when a check does. It said before that they couldn't be tested, which was wrong.
- The website's home page leads with what the tool does and how to try it.

## 0.14.1

- The same code as 0.14.0. npm accepted 0.14.0 of the main package but didn't serve it, so the release workflow stopped before moving `v0` or listing the version in the MCP Registry. Use 0.14.1.

## 0.14.0

- `verify` ends with the ways into your data: tables, views, database functions the API can call, storage buckets, API routes, server actions and edge functions, and how many of each a rule tests. Kinds ValidationRoom can't test yet (database functions, server actions, edge functions) are listed as such. Before, a line said how many tables had a rule, which read as full coverage when it wasn't. The report has the same list.
- `init` says what it found in the app before drafting any rule, in plain sentences, and on a terminal asks whether that's right. The scan and any correction go to the models, so rules fit how the app works.
- A failed view rule now names the other views that are open in the same way but showed no rows for the test data.
- Discovery reads the database functions Supabase's API can call.
- The release workflow waits until npm serves every package and then installs the new version, so a release that reports success can be installed.
- sigstore 5, which removes the deprecated `glob` package and its warning on install.

## 0.13.0

- A `private` rule can name a view. Views that run with their owner's rights skip the tables' row level security, and Supabase's API serves them to visitors by default, so an app can have every table closed and still hand out rows through a view. Discovery now reads views, `verify` asks each named view for a row as a visitor and as signed-in test users, and `init` adds a rule for views of this kind. A view that answers but shows nothing for the test data, such as totals above a threshold, comes back as not tested, with the reason. vr/supabase-anon 0.3.0.
- Views the API serves count towards table coverage, so `min_coverage` and `--require-complete` can now fail for an app with a view that no rule names.
- Findings that Supabase's linter marks as errors are listed under "Worth a look" in the terminal and the report. Before, they were folded into a count of notes.
- `init` leaves out rules about signed-in users that a model drafted for an app that signs nobody in with Supabase, and says which it left out. Before, a description that mentioned members could produce rules that failed for no reason.

## 0.12.0

- Opened in a terminal, `validationroom` draws its name in block letters with a green tick, coloured to suit the terminal (24-bit, 256 or 16 colours). A narrow window gets the name on two lines; a very narrow one, a non-UTF-8 terminal, a pipe or CI gets the small mark as before.
- The interactive session reads as one place. Its welcome no longer lists the terminal commands just before the prompt, and advice inside it names the slash commands ("Type /start", "See it with: /passport"). Typing a command with the program's name in front ("validationroom init", "npx validationroom verify", "vr init") runs it, and "shell" says you're already in. Command names aren't case-sensitive.
- `start` says what to do next when it finishes: `init` when there is no contract, otherwise start the app and `verify`, with `use-local` first when the app's .env files point at a hosted Supabase. Run outside an app folder, it says so and how to find the app, rather than that the app has no migrations.
- `doctor` outside an app folder checks only Node, Docker and the AI key. It counts a local Supabase named in `SUPABASE_URL` that answers, such as one started from a monorepo's root. Long advice wraps to fit an 80-column window.
- Plainer results. Failures say what a test user did ("vr_a read another test user's rows"); a route that couldn't be tested because the app wasn't running says so and how to start it; `verify` ends with "Results: 2 failed · 2 held · 1 not tested · 6 notes"; without an AI key it says what that means for the report. Only wording changes, so plugin versions are unchanged.
- The package also installs a `vr` command, for people who install it with `npm install -g validationroom`.
- CI runs the built CLI in a pseudo-terminal on the fixture app, through a whole session, and checks what the screen shows.

## 0.11.0

- The release workflow moves the GitHub Action's `v0` tag to each new 0.x release itself, once the release job has worked, and only for the newest tag.

- Isolation update probes can test more tables. A table whose only changeable column is one the database fills in, such as `created_at` or `updated_at`, is tested through that column, and enum columns are written with one of their own labels. If the test row already holds the probe's value, the probe writes a second value, so a refused change can't look like a change and a real one can't be missed. Timestamps are compared as instants, whatever format Postgres returns. On the 25 real apps, 15 rules couldn't be tested for these reasons. vr/supabase-isolation 0.3.0.
- `client_secrets` now also fails on a key written into any file git tracks, such as a seed script at the top of the repo, since it is readable by anyone who can read the repo. Files git doesn't track are left out, and so are Supabase's public local demo keys in the source. On the 25 real apps it found one app with its service-role key in three committed scripts. vr/client-secrets 0.2.0.
- A new rule, `webhook_signature`: a webhook route refuses a made-up event with no signature, and one with signature headers that can't verify (in the shapes Stripe, GitHub, Svix and Standard Webhooks use). Plugin vr/webhook-signature 0.1.0, in `@validationroom/plugin-next-route-auth`. `init` adds it for POST routes whose path names webhooks or hooks.
- `init` adds a `route_auth` rule for debug, test, seed, reset and dev routes, so they don't answer visitors who aren't signed in.
- `init` writes a contract even when neither a model nor the schema points to a rule about whose data is whose (no table with a user id column, no private bucket). The contract then has the check that no secret key reaches the browser, and init says how to add rules about the data. Before, it stopped without writing anything.

## 0.10.0

- validationroom.com/verify checks a receipt without installing anything: paste a receipt id or link, or choose a receipt file. It verifies the Sigstore signature and names the workflow that signed it, checks the expiry, and says whether the receipt is in the public log and whether the log's hash chain up to it is unbroken. Receipt pages now run the same check as they load and say the result in plain words.
- A new rule, `client_secrets`: no secret key reaches the browser. It reads the app's built browser bundle, when the app has been built here, and its source, for keys such as the Supabase service-role key, `sb_secret_` keys, live Stripe keys and AI and cloud keys, and for browser-prefixed variables such as `VITE_SUPABASE_SERVICE_ROLE_KEY`. Findings give the kind of key, the file and the line, never the value. `init` adds the rule to every new contract. Plugin vr/client-secrets 0.1.0, built in.
- `init` and discovery find the server routes of TanStack Start apps (what newer Lovable apps use), so the API route checks cover them too. Server functions (`createServerFn`) aren't read yet. `doctor` passes a TanStack Start app with a routes folder instead of warning.
- When Supabase Auth can't create a test user, verify now finds the reason on the local copy: it tries one synthetic sign-up inside a transaction, as the role Supabase Auth uses, reads the error Postgres gives and rolls it back. The message names the failing table, column or function and the trigger that needs it, or lists the triggers that make the same row twice, and says how to bring the live project's version into a migration.
- The release workflow lists each new version in the MCP Registry itself, once npm serves it, so a release no longer needs `mcp-publisher` run by hand.

## 0.9.0

- `validationroom start` (and `/start`, and `vr_start` for coding agents) starts local Supabase and builds the app's database from its migrations, working round the migrations that stop `supabase start` on a fresh database: rows for users that only exist in the live project, things created twice, tables made in the dashboard, changes only Supabase may make. It changes none of the app's files. `.validationroom/local-copy.json` lists what didn't apply as written, and the report marks the results on any table whose structure or policies may differ from the live app.
- Messages that said to run `supabase start` now point to `npx validationroom start`, and the GitHub Action starts Supabase with it too (falling back to `supabase start` with an older CLI).
- Storage buckets that only take some file types (images, say) can now be tested: test files are uploaded with a type the bucket accepts, so a refused type can no longer look like a policy holding. Plugin vr/supabase-storage 0.1.1.
- When a test user can't be created because a trigger on `auth.users` fails, the error says so.
- validationroom.com sends security headers on every page.
- The TLS and encryption checks now verify certificates. An endpoint whose certificate doesn't verify is reported as such, and isn't inspected further.
- Fixes for findings from CodeQL: trailing slashes, status lists and route placeholders are handled without regular expressions that could take quadratic time on long input; report table cells escape backslashes; settings files are read without a check-then-read gap.

## 0.8.2

- The first release published to npm by the release workflow, with npm trusted publishing and provenance, instead of from a laptop. The packages on npm are the same files as the signed GitHub release. No change to what ValidationRoom does.

## 0.8.1

- Every prompt is checked just before it is sent to an AI model; one that looks like it holds a key, a token, a database password or test data is refused and nothing is sent.
- `validationroom prompts` prints, word for word, what would be sent to AI models for an app, and sends nothing.
- CI now proves on every change that a full run only opens connections to the machine it runs on, and property tests try thousands of generated inputs against the local-only guard, the app data check and the prompt guard.

## 0.8.0

- Journeys: checks in several steps, as one or more test users, with values carried between steps. They cover things one request can't show, such as a slot being booked twice. Plugin vr/journeys 0.1.0.
- `init` asks what the app is for, who uses it and what must never happen (or takes `--purpose`, `--users` and `--never`), keeps the answers in the contract as `app.intent`, and gives them to the models, which can propose journeys from them. `vr_init` takes the same answers.
- A re-run of `init` keeps everything in the existing contract's `app` and `policy`, not only the name.

## 0.7.1

- `validationroom use-local` writes the local Supabase settings to `.env.development.local`, so the app's dev server uses local data. `doctor` and `verify` point to it.
- Version tags build signed GitHub releases.

## 0.7.0

- `init` works without an AI key: it drafts rules from the database schema, and falls back to that when every AI vendor fails.
- Tests that go through the app don't run when the app's `.env` files point at a hosted database, so nothing can reach real data.
- `doctor` spots repos whose migrations can't rebuild their database, and says how to fix each cause.
- Seeding fills the rules' owner columns, reuses rows made by sign-up triggers and handles tables that point at themselves.
- Keys saved with `/connect` beat the app's own `.env` files.
- vr/supabase-isolation 0.2.0: select probes use the seed record when the owner can't read back.

## 0.6.0

- `protected_columns`: users can't change their own role, plan, price or credits.
- The GitHub Action publishes failed runs too, without the failure details.
- Listed in the MCP Registry as `io.github.reynolds-uk/validationroom`.

## 0.5.0

- Says first when a project is out of scope, checks the setup in order, and `vr_doctor` over MCP.

## 0.4.0 and 0.4.1

- Reports lead with what broke. An example repo with a planted flaw. Corrected plugin versions.

## 0.3.0

- The post-quantum check: the `tls` rule, `validationroom pqc` and the checker on the site.

## 0.2.0

- Passports, policies and a versioned method statement.

## 0.1.x

- First releases: the interactive session, free models, the GitHub repo picker, route and YAML checks, and the setup check.
