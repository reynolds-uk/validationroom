# Threat model

This covers what ValidationRoom runs, what it touches and what can go wrong. It is a working document, not a legal opinion. Section 12 of `SPEC.md` has the one-page summary.

## What it does

ValidationRoom tests a web app running on the user's own machine or in CI. A Supabase app gets the database and storage checks whatever its front end; any other app gets route, page, key and webhook checks (app-only mode). It discovers the app's schema, seeds marked synthetic rows, probes data access as a few test personas, judges the results, writes a receipt and tears the rows down. The access map asks the app's own routes with no seeded data. It never actively tests a remote deployment. The one exception is passive: the `tls` rule and `validationroom pqc` make ordinary TLS handshakes with a public HTTPS site, the same a browser makes. They send no request and read nothing from the app, and the website's checker only connects to public addresses on port 443.

## Assets

- The app's real data. ValidationRoom must not reach it, and must not keep any value from the local copy.
- The local Supabase keys, especially the service-role key.
- The model keys the user brings.
- The integrity of the receipt log and its published head.
- The user's machine, where plugin code runs.
- The honesty of the output. A wrong pass is worse than a missing test.

## Actors and what they might do

| Actor                                | Interest                                                     | Control                                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A plugin with a bug or bad intent    | Read real data, escape its scope, leak a key, forge a pass   | Manifest permissions are enforced per call. Persona clients carry sessions in closures. The service role is never passed to a probe plugin. A judge's outcome is checked against the observations.      |
| A model provider or prompt injection | Make a model propose something harmful or overstate a result | Models only propose rules, hypotheses and explanations. A human confirms rules. Hypotheses must map to a registered probe. Only deterministic judges set outcomes. Response bodies never go to a model. |
| A forged or replayed receipt         | Get a receipt into the log that the repo did not produce     | The log accepts Sigstore-signed bundles only, checks the identity against the subject repo, rate-limits per repo and per caller, and chains entries by hash.                                            |
| Log tampering                        | Edit or delete a published receipt                           | The table is append-only with a trigger that refuses update and delete. Each entry hash covers the row and the row before it. The head is published daily.                                              |
| Log spam                             | Fill the log with signed rubbish                             | Signed receipts only, a fixed-window limit per repo and per address, and a bounded amount of work before the signature check.                                                                           |
| A malicious app under test           | Attack the runner through the tested app                     | The runner talks to loopback only. Bodies are redacted. The app is not trusted for anything but its responses.                                                                                          |

## Local-only guard

Every entry point that takes a Supabase, app or database URL checks it. `assertLoopbackUrl` accepts `127.0.0.1`, `::1` and `localhost` over http, https, postgres or postgresql. It refuses every other host, including look-alike subdomains, and its error message never includes credentials. The runner refuses a non-loopback target rather than warning about it.

## Synthetic data

Seeding creates `vr_a`, `vr_b` and `vr_admin` through the local admin API and inserts rows whose values contain a `VR-<run>-…` marker. Probes act only on rows created by that run. Teardown removes what the run recorded, in reverse order, and runs even when the work throws. Discovery reads catalog and configuration tables, never application rows.

A few steps touch the local database or the app's files directly, all on this machine:

- `validationroom start` applies the app's migrations to the local database itself, so it can work round statements that don't replay. It skips row inserts that fail, and records what it skipped (the kind of statement and the table, never values).
- When Supabase Auth can't create a test user, verify tries one made-up sign-up in the local database, inside a transaction, as the role Supabase Auth uses, reads the error and rolls it back. Nothing is kept.
- The `client_secrets` rule reads the app's files: the source files git tracks (it runs `git ls-files`) and, if the app has been built, the files a browser downloads. It records the kind of key, the file and the line, never the key.
- The `webhook_signature` rule sends the local app's webhook routes a made-up event marked `VR-webhook-…`, with no signature and with one that can't verify.

## The access map

`validationroom map` has no seeded rows of its own to look for in the app's routes, so it works differently. It sends the local app one `GET` request for each route and page it finds, with no session, and with a made-up id where a path has a variable part. It leaves out paths whose name says that asking does something. What the app answers can include data already in the local copy. The answer is read in memory to tell whether it is data, a refusal or a page; the names of the fields are shown, those of routes open on purpose are saved in the map file, and no value is kept or sent to a model. A key that looks like data, such as an email address used as a key, is written as `*`. When the app's settings point at a hosted database, nothing is sent. On a Supabase app the tables are asked with seeded rows, as in any other run. Adding, changing and deleting are tried straight on the local database, in a transaction that is always rolled back. It acts only on the seeded row, and refuses a database that isn't on this machine. A rollback doesn't undo what a trigger does outside the database, or numbers taken from a sequence.

The saved map, `validationroom.map.json`, holds routes and whether each is open on purpose or closed. A coding agent can edit that file, as it can edit any file. The change shows in review, and the GitHub Action lists what a pull request itself marks as open.

## The Claude Code plugin

The plugin's script runs when a message is sent and when Claude finishes. It compares file sizes and times, and uses `lsof` and `ps` to see which program answers on the app's port. It doesn't read the conversation, call a model or send anything off the machine. It runs `validationroom map --check` at the plugin's own version, which writes nothing to the project.

The hooks for Cursor and Codex run the same script, from the `validationroom` package at the version written in the project's hooks file. They read the event the agent sends for its folder and session, and nothing else in it.

`validationroom setup` can record that ValidationRoom may start the app for a check when nobody is there to ask (added in 0.26). Starting an app runs code from the project, so the answer is kept in the person's own config folder, where a repository can't write it, and it covers the start command and script as they were. If those change, for example after pulling somebody else's branch, the app isn't started until the person agrees again. The app is never started when its settings point at a hosted database.

## App-only mode

With no Supabase project there is no seeded data and only one persona, `anon`, unless the app has its own sign-in and the contract says how to use it (see below). That weakens what a clean run shows. A `not_reproduced` result for `anon` means a stranger's request did not reach the thing, not that no signed-in user can reach another's data. Only an `ownership` rule tests that. A route the pattern reader missed is not tested unless the owner lists it. A `private_content` rule finds only the text the owner lists, so a clean result covers those strings and no others. The receipt records `"mode": "app-only"` so a reader can tell. The secret scan of served scripts fetches the front page and up to 40 same-origin scripts from the app on the loopback address; it keeps no body, and a script the app does not serve is not read.

## Signing in through the app

With an `auth:` block, an app-only run signs two test users up and in through the app's own requests. The addresses are at `validationroom.test`, which nobody can receive mail at, and the passwords are random and made for the run. Passwords and session cookies are held in memory for the run and are not written to the receipt, the report, the terminal, the evidence or the passport. The requests go to the app on the loopback address only. Sign-in that needs a captcha, a confirmed email or another company's sign-in is not worked round: the run stops and the rules that need users are `not_tested`. The users are left in the local app's data, because the run has no access to its database. An `ownership` rule shows what one signed-in user can do to a record another made through the requests the rule names; a record reachable through some other request is not covered by it. The owner can supply two accounts or two sessions in settings (`VR_USER_A_*`, `VR_USER_B_*`) instead. They are sent only to the local app, are never printed, and are in no report, receipt or evidence. Two that are the same are refused, because one user reaching their own data would read as a failure.

## Keys and secrets

The service-role key is used to make the test rows, to put them back when a test got through and changed one, and to remove them. A plugin can ask for a row to be put back and can't read anything that way: only rows that name one of the run's own users or rows are touched (`packages/core/src/seed/repair.ts`). The key is not passed to plugin contexts or model prompts. Plugins get persona sessions and the anon key inside closures. Receipts and reports contain rule ids, outcomes, short details and evidence fingerprints, not bodies or keys. The log stores the signed bundle, which is public by design.

## The CMA section 3A posture

Section 3A of the Computer Misuse Act 1990 covers making, supplying or obtaining articles for use in computer misuse offences. ValidationRoom is built to stay clearly outside that use:

- It only tests a system on loopback, on the machine or CI runner the user controls.
- It creates its own synthetic users and rows. It does not change real accounts or real data, and sends nothing to an app whose settings point at a hosted database.
- It reproduces access-control failures with ordinary requests. It does not use exploit payloads, malware, privilege-escalation chains, persistence, lateral movement or data exfiltration.
- It does not try to bypass network controls or attack the host.
- Actively testing a remote or third-party system is out of scope. It waits for legal review, as `SPEC.md` §16 says. Passive TLS handshakes are the only remote contact.

Nothing in this tool authorises testing a system the user does not own or have permission to test. The loopback check is a technical limit, not a permission.

## Residual risks

- Plugin code runs with the user's own operating-system permissions. The sandbox is the manifest and context, not a process boundary.
- The rate limiter is in memory, so each server instance counts separately.
- The published log head is stored in the same database as the log. It detects an edited row through the chain, but a rewritten head would need a copy kept elsewhere, which a real deployment should do.
- A local receipt is unsigned. It is useful to the developer and cannot be published.
- Model output is untrusted prose. It is kept out of every outcome, but a reader can still be misled by a confident explanation, so the report shows the judged results next to it.

## Out of scope

Remote, preview and production testing; multi-tenancy; accounts and billing; other backends; and journeys that check features work rather than that a rule holds. See `SPEC.md` §4.
