# ValidationRoom GitHub Action

Runs a verify against the app in the job (and a local Supabase, when the app uses one), comments the report on a pull request, uploads the receipt and fails the job when the run doesn't meet the contract's policy. With no policy, that means a rule came back `proven_fail`.

```yaml
permissions:
  contents: read
  pull-requests: write
  id-token: write # Sigstore signs the receipt with the job's OIDC identity

jobs:
  validate:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    concurrency:
      group: validationroom-${{ github.ref }}
      cancel-in-progress: true
    steps:
      - uses: actions/checkout@v4
      - uses: reynolds-uk/validationroom/action@v0
        with:
          contract: validationroom.yaml
          app-start-command: npm run dev
          install-command: npm ci
```

The action starts Supabase, starts the app, runs `validationroom verify --sign`, comments `.validationroom/report.md` on the pull request, uploads `.validationroom/receipt.json` and `.validationroom/receipt.dsse.json`, and fails when the verify exits non-zero, which is what the policy decides. On a push to `main`, the signed receipt of a run that finished is published to the public log, whether it passed or failed, so the passport is an honest history. A failed rule's outcome is public, but which request got through stays in the job's report, not in the published receipt. A run that crashed is not published. and the job summary shows the passport link and the badge markdown. `publish` decides this: the default, `auto`, publishes for public repos and not for private ones, because a published receipt shows the repo's name and results to anyone. Set `true` or `false` to choose yourself.

An app with no Supabase project works too: the action sees there is no `supabase/` folder and no `@supabase/` package, skips the database steps and does an app-only run. In a repository that has Supabase somewhere else, set `supabase: "false"` for the app that doesn't use it. The job summary gives the counts and says which kind of run it was. The upload also holds `receipt.intoto.json`, the result as an in-toto test-result statement.

GitHub names the check after the job. Name the job `ValidationRoom`, as [examples/release-gate](../examples/release-gate) does, and you can require that check to stop a merge, and to hold back a Vercel production build ([docs/vercel.md](../docs/vercel.md)).

To stop a pull request from merging when the run fails, make the job a required status check in the repo's branch protection rules (Settings, then Branches).

The action does not set up a package manager. `install-command` defaults to `npm ci`; pnpm users should set up pnpm in their workflow and pass `install-command: pnpm i --frozen-lockfile`.

The app must answer on `app-url` (default `http://127.0.0.1:3000`) and read `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from the environment, which the action exports from the local Supabase instance.

If the app's server code uses the Supabase service-role key (to read data on the server, say), set `app-service-role-key: true`. The app then gets the key of the local copy in the job, so routes that use it can be tested. Without it they fail before they reach the data, and come back not tested.

In a repository that holds more than one app, set `app-dir` to the folder of the app to test, for example `apps/web`.

If the app's settings name a hosted database, the action sends the app nothing and those rules come back not tested. Give the app a database in the job, such as a Postgres service. When it already has one and the setting is only left over, set `app-uses-local-data: "true"`.

Inputs: `publish`, `contract`, `supabase` (`auto`, `true` or `false`), `app-dir`, `app-uses-local-data`, `app-service-role-key`, `app-start-command`, `app-url`, `install-command`, `cli-command`, `log-url`, `node-version` (default 22; the CLI needs 22 or later).

[validationroom-example](https://github.com/reynolds-uk/validationroom-example) shows it in a separate repo, including a pull request it fails. This repository also runs the action on itself: see [.github/workflows/validationroom.yml](../.github/workflows/validationroom.yml).

Nothing here tests a deployed app. The action runs against the local Supabase and the local app in the job.
