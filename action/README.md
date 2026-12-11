# ValidationRoom GitHub Action

Runs a verify against a local Supabase and app in the job, comments the report on a pull request, uploads the receipt and fails the job when the run doesn't meet the contract's policy. With no policy, that means a rule came back `proven_fail`.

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

The action starts Supabase, starts the app, runs `validationroom verify --sign`, comments `.validationroom/report.md` on the pull request, uploads `.validationroom/receipt.json` and `.validationroom/receipt.dsse.json`, and fails when the verify exits non-zero, which is what the policy decides. `publish: true` posts the signed receipt to the log, and only runs on `main` after a successful verify.

The action does not set up a package manager. `install-command` defaults to `npm ci`; pnpm users should set up pnpm in their workflow and pass `install-command: pnpm i --frozen-lockfile`.

The app must answer on `app-url` (default `http://127.0.0.1:3000`) and read `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from the environment, which the action exports from the local Supabase instance.

In a monorepo, set `app-dir` to the folder of the Next.js app, for example `apps/web`.

Inputs: `publish`, `contract`, `app-dir`, `app-start-command`, `app-url`, `install-command`, `cli-command`, `log-url`, `node-version` (default 22; the CLI needs 22 or later).

This repository runs the action on itself: see [.github/workflows/validationroom.yml](../.github/workflows/validationroom.yml).

Nothing here tests a deployed app. The action runs against the local Supabase and the local app in the job.
