# Stop a release when a rule breaks

A small app and a workflow that show the whole loop: ValidationRoom runs on every push, and a broken rule turns a GitHub check red. A red check can stop a merge, and it can stop your host from releasing the build.

The app is a notes server with no framework, no database and no dependencies. Its contract, `validationroom.yaml`, has one rule: the notes routes don't answer a visitor who isn't signed in. Its access map, `validationroom.map.json`, says which routes are open on purpose.

`npx validationroom demo` runs a copy of this app, takes the check out and puts it back.

## Try it on your machine

```bash
cd examples/release-gate
npm start
```

In a second terminal, in the same folder:

```bash
APP_URL=http://127.0.0.1:3000 npx validationroom verify
```

The run passes. Now plant the flaw. Stop the app and start it like this:

```bash
LEAVE_NOTES_OPEN=1 npm start
```

Run verify again. It fails, exits with 1, and names the request that got through: `GET /api/notes answered anon with HTTP 200.`

## Use it as a check

1. Copy `validationroom.yml` from this folder to `.github/workflows/validationroom.yml` in your own repository, next to your own `validationroom.map.json` (from `npx validationroom map`), `validationroom.yaml`, or both. Change `install-command` and `app-start-command` to the ones your app uses.
2. Push. The workflow adds a check called `ValidationRoom` to every commit and pull request.
3. To stop a merge: in GitHub, open Settings, then Branches (or Rules), and make `ValidationRoom` a required status check for your main branch.
4. To stop a release on Vercel: see [docs/vercel.md](../../docs/vercel.md).

The job also uploads the receipt, the report and `receipt.intoto.json`, an in-toto statement of the result that other tools can read.

## What a green check means

Nothing was open that the map doesn't say is open on purpose, and the rules in the contract were tried with real requests against the app in the job and none was broken. It says nothing about anything the map and the rules don't cover, and nothing about your live site. The job summary says whether the database was tested or the run was app-only.
