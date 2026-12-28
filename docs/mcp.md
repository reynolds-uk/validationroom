# MCP server

`validationroom mcp` starts a stdio MCP server, so a coding agent can see who can reach
what in your app, suggest rules, test them and read what to fix. It needs no AI key.

In Claude Code, install [the plugin](https://validationroom.com/docs/claude-code) instead: it
includes this server and checks by itself after each change.

It works on any web app that runs on this machine, and tests the database as well when the
app uses Supabase. On an app with no Supabase, the agent should carry on: the database
tests are skipped and the app's own routes are tested.

| Tool                 | What it does                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `vr_map`             | Asks the running app who can reach what, and says what opened up. Start here.                |
| `vr_doctor`          | Checks the project and the machine, says what is missing and what to do next.                |
| `vr_start`           | Starts local Supabase and builds the database from the app's migrations, working round ones that don't replay. |
| `vr_propose_rules`   | Drafts the rules file from rules the agent suggests. You agree each one.                     |
| `vr_init`            | Drafts rules with your own AI key, or from the database schema, and returns one question.    |
| `vr_answer_question` | Sends your answer to the waiting question and returns the next one, or the finished summary. |
| `vr_verify`          | Runs the rules against the local app and writes the report and receipt.                      |
| `vr_get_report`      | Returns the Markdown report from the last verify.                                            |
| `vr_get_fix_prompts` | Returns one fix prompt for each rule that broke, built from the request that got through.    |

## What is your decision

Some questions are only yours: which routes are meant to be open, and which rules should
always be true. When your agent's app supports MCP forms, the server puts the question
in front of you and the agent sees only the result. When it doesn't, `vr_map` sends you to your
own terminal, and `vr_propose_rules` returns each question for the agent to put to you.

An agent could still pass on an answer you didn't give, or edit the files. Both files are meant
to be committed, so read the change in review.

## Rules from your agent

`vr_propose_rules` with no rules returns what a rule may say and what was found in the app. The
agent then reads the code and calls it again with its suggestions. A rule that names a
table, column or storage bucket the app doesn't have is left out, with the reason. Requests to the
running app decide every result, never the agent.

If the same AI built the app, it may miss the same thing twice. A second AI company can
suggest rules: run `npx validationroom` in a terminal, type `/connect` to add a key, then `/init`.

On an app with its own sign-in, the agent can also pass `auth`: how a test user signs up and in. See
[Apps with their own sign-in](https://validationroom.com/docs/own-sign-in).

Before drafting, the agent asks what the app is for, who uses it and what must never
happen. Your answers are passed as `purpose`, `users` and `never`, and kept in the rules file
under `app.intent`.

## Setup

Start your app, and for a Supabase app run `npx validationroom start` first. The server
finds the app's address and the local Supabase settings itself.

### Claude Code

The plugin is the better way in. For the tools alone:

```sh
claude mcp add validationroom -- npx -y validationroom mcp
```

### Cursor

Add a server to `.cursor/mcp.json` in the project, or to
`~/.cursor/mcp.json` for every project:

```json
{
  "mcpServers": {
    "validationroom": {
      "command": "npx",
      "args": ["-y", "validationroom", "mcp"]
    }
  }
}
```

### OpenCode

Add a local server under `mcp.servers` in `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "validationroom": {
        "type": "local",
        "command": ["npx", "-y", "validationroom", "mcp"]
      }
    }
  }
}
```

From a checkout, build first and point the client at the built CLI instead of
`npx`: `node /path/to/validationroom/packages/cli/dist/cli.js mcp`.

## Settings

Most apps need none of these. The MCP server reads the same settings as the CLI commands:

- `SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`) and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`, used for seeding only and never passed to plugins or models
- `DATABASE_URL`
- `APP_URL`, when the app answers somewhere its own files don't say
- `AI_GATEWAY_API_KEY`, or a key for at least one of `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `GOOGLE_GENERATIVE_AI_API_KEY`, for `vr_init`, extra test cases and a written summary. Two vendors are better. Nothing else needs a key.

Each tool works on the folder the server was started in, unless you pass `app_dir`. The `app_dir` description gives that folder as an absolute path, and every error names the folder it used. When the Supabase settings aren't set, each call reads them from `supabase status` in the app's folder, and AI keys from `.env.local` or `.env` there. Started from your app's folder with local Supabase running, it usually needs no `-e` settings at all.

Before init or verify does anything, it checks in this order and stops at the first problem: whether the folder has a Supabase project (a `supabase/` folder or an `@supabase` package), whether there is a contract (verify only), and whether the Supabase CLI is installed, Docker is running and local Supabase is up. Each message says which one it was.

Every URL must be loopback. The runner refuses anything else.

## Example session

This is an example of the tool flow, not a recorded run.

```text
agent: vr_map {}
server: Opened up since the last map (1)
          GET /api/invoices  answered with 12 items: email, total, id. It was closed before
        1 way in needs closing, or your word that it's meant to be open.
        To close them:
          These answer a request with no session: GET /api/invoices.
          Make each one check for a signed-in user on the server before it reads any data,
          and answer 401 when there isn't one.
          Then call vr_map again.
```

## Status

The tools are tested with the MCP client library, and the plugin's check is tested against
the built command and a running app on every push. The plugin has also been run in a live
Claude Code session on one of our own apps. We haven't yet run the server in a live Cursor
session.
