# ValidationRoom for Claude Code

When Claude finishes a turn that changed your app's server code, sign-in, migrations or access rules, this plugin asks your running app who can reach what. If something opened up, Claude is told the request that got through and carries on until it is closed or it has told you.

## Install

In your app's folder, `npx validationroom setup` makes the first map, asks what is meant to be open and adds this plugin. To add it yourself:

```bash
claude plugin marketplace add reynolds-uk/validationroom
claude plugin install validationroom@validationroom
```

Then, in Claude Code with your app running, type `/validationroom:map`. It makes the first map and asks which open routes are meant to be open. From then on it checks by itself.

## What it runs

- `scripts/check.mjs`, when you send a message and when Claude finishes. It compares file sizes and times to see what changed. It reads no conversation, calls no AI model and sends nothing off your machine.
- `npx validationroom@<this version> map --check --json`, only after a change that matters. It sends GET requests to your app on this machine and writes nothing to your project. On a Supabase app it makes test rows in your local database and removes them. It sends nothing when your app's settings point at a hosted database.
- The ValidationRoom MCP server, for the map, the rules and the results.

The first run downloads `validationroom` from npm.

## What it doesn't do

- It doesn't start your app unless you have said it may, which `npx validationroom setup` asks. If the app isn't running, it says the change wasn't tested and tests it next time.
- It never stops Claude more than twice in one turn.
- It doesn't decide what is meant to be open. You do. Claude could still edit the saved map, as it can edit any file, and that shows as a changed line in review.
- It doesn't test one signed-in user against another through your app's routes. `/validationroom:rules` does that.

[Docs](https://validationroom.com/docs/claude-code) · [Source](https://github.com/reynolds-uk/validationroom/tree/main/claude-plugin) · Apache-2.0
