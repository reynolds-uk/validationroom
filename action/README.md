# ValidationRoom GitHub Action

On each pull request it starts a copy of your app in the job, asks it who can reach what, and comments with what opened up. The job fails when something is open that nobody has agreed to, when one of your rules breaks, or when the saved map couldn't be checked. A green check means the app was asked and everything open was agreed to.

```yaml
name: ValidationRoom
on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write
  id-token: write # signs the result with the job's own identity

jobs:
  ValidationRoom:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    concurrency:
      group: validationroom-${{ github.ref }}
      cancel-in-progress: true
    steps:
      - uses: actions/checkout@v4
      - uses: reynolds-uk/validationroom/action@v0
        with:
          install-command: npm ci
          app-start-command: npm run dev
```

It needs one of these in the repository, or both:

- `validationroom.map.json`, from `npx validationroom map`. The job compares the app with it.
- `validationroom.yaml`, from `npx validationroom init`. The job tests its rules.

## The comment

Each pull request gets one comment, kept up to date as you push. It leads with what needs a person:

1. What opened up, with the names of the fields that came back.
2. What was open before this pull request and nobody has agreed to. It fails the check as well, until somebody ticks it or closes it.
3. What is open on purpose and now gives fields nobody has agreed to. This is a warning and doesn't fail the check.
4. What the pull request itself marks as meant to be open. A coding agent can edit the saved map, so a person should read this part.
5. Rules that broke, with a prompt for your coding agent.

The title also counts what couldn't be told either way, such as a route that answered with an error, and what wasn't tested. Those don't fail the check.

[Pull request 48](https://github.com/reynolds-uk/validationroom/pull/48) on this repository is a real example. A sign-in check is taken out of a small app, the check fails and the comment says what opened.

The same text is on the job's summary page. A pull request from a fork can't be commented on, so look there.

To agree to something, run `npx validationroom map` on your machine, tick it and commit the file.

## Stop a merge or a release

GitHub names the check after the job. To stop a merge, make that check required in the repository's branch rules. Vercel can hold back a production build until it passes: see [docs/vercel.md](../docs/vercel.md). [examples/release-gate](../examples/release-gate) is a small app with a workflow to copy.

## Your app in the job

- **It must answer on `app-url`**, which is `http://127.0.0.1:3000` unless you say.
- **Package manager.** `install-command` is `npm ci` unless you say. For pnpm, set it up first and pass `pnpm i --frozen-lockfile`.
- **Supabase.** If the app uses it, the job starts a local copy built from your migrations, and gives the app its address and public key in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. If your server code needs the service-role key, set `app-service-role-key: true` to give it the local copy's key.
- **Any other database.** Give the job one, such as a Postgres service. If the app's settings name a hosted database, the action sends the app nothing, says so, and fails if there is a saved map it should have checked. If the setting is only left over, set `app-uses-local-data: "true"`.
- **More than one app.** Set `app-dir`, for example `apps/web`. Each app gets its own comment. Set `supabase: "false"` for one that doesn't use it.
- **Its own sign-in.** The run signs up two test users. If your app won't allow that, pass two test accounts as secrets in `env:`, as `VR_USER_A_EMAIL` and the others in [the docs](https://validationroom.com/docs/own-sign-in).

## The record

With a `validationroom.yaml`, each run makes a receipt tied to the commit and signed in the job. On a push to `main`, a public repository's receipt is published to the public log, passed or failed, so its [passport](https://validationroom.com/docs/passport) is an honest history. The published receipt names the rules that broke and not the request that got through. A private repository's is not published. `publish: "true"` or `"false"` decides it yourself.

Every run uploads its files as `validationroom-receipt`, with the folder's name on the end when `app-dir` is set (`validationroom-receipt-apps-web`): the comment, the full report, the map's result and the receipt.

## Inputs

`install-command`, `app-start-command`, `app-url`, `app-dir`, `contract`, `supabase` (`auto`, `true` or `false`), `app-service-role-key`, `app-uses-local-data`, `publish` (`auto`, `true` or `false`), `cli-command`, `log-url` and `node-version` (22 unless you say; it needs 22 or later).

[validationroom-example](https://github.com/reynolds-uk/validationroom-example) shows it in a separate repository. This repository [runs it on itself](../.github/workflows/validationroom.yml).
