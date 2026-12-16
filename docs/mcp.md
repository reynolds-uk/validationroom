# MCP server

`validationroom mcp` starts a stdio MCP server so a coding agent can draft a
contract, answer its questions with you, run a verify and read the results.

It works on any web app that runs on this machine, and tests the database as well when the
app uses Supabase. The server's instructions and the descriptions of `vr_doctor`, `vr_init`
and `vr_verify` say so. On an app with no Supabase, the agent should carry on: the database
tests are skipped and the app's own routes are tested.

The server exposes six tools:

| Tool                 | What it does                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `vr_doctor`          | Checks the project and the machine, says what is missing and what to do next. Start here.   |
| `vr_start`           | Starts local Supabase and builds the database from the app's migrations, working round ones that don't replay. |
| `vr_init`            | Discovers the app, drafts rules and returns one question.                                    |
| `vr_answer_question` | Sends your answer to the waiting question and returns the next one, or the finished summary. |
| `vr_verify`          | Runs the deterministic probes and writes the report and receipt.                             |
| `vr_get_report`      | Returns the Markdown report from the last verify.                                            |
| `vr_get_fix_prompts` | Returns the summary and one fix prompt per `proven_fail` rule.                               |

Before `vr_init`, the agent asks you three things: what the app is for, who uses
it, and what must never happen. It passes your answers as `purpose`, `users` and
`never` (a list), and they are kept in the contract under `app.intent`. The
models use them to choose rules, including journeys for things that take more
than one request to show, such as a slot being booked twice. Your answers are
only ever a description of the app: they never decide whether a rule passes.

`vr_init` never answers a question itself. It returns the question, and the
agent has to ask you. An empty answer is rejected, so the default is only used
when you type it.

## Setup

The server is started by the MCP client, so each client needs the command and
the environment variables that `init` and `verify` would otherwise get from
your shell.

### Claude Code

```sh
claude mcp add validationroom -- npx -y validationroom mcp
```

Pass settings with repeated `-e` flags before the `--`:

```sh
claude mcp add validationroom \
  -e SUPABASE_URL=http://127.0.0.1:54321 \
  -e NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key> \
  -e SUPABASE_SERVICE_ROLE_KEY=<service-role-key> \
  -e DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  -e APP_URL=http://127.0.0.1:3000 \
  -- npx -y validationroom mcp
```

### Cursor

Add a server to `.cursor/mcp.json` in the project, or to
`~/.cursor/mcp.json` for every project:

```json
{
  "mcpServers": {
    "validationroom": {
      "command": "npx",
      "args": ["-y", "validationroom", "mcp"],
      "env": {
        "SUPABASE_URL": "http://127.0.0.1:54321",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY": "<anon-key>",
        "SUPABASE_SERVICE_ROLE_KEY": "<service-role-key>",
        "DATABASE_URL": "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
        "APP_URL": "http://127.0.0.1:3000"
      }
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
        "command": ["npx", "-y", "validationroom", "mcp"],
        "environment": {
          "SUPABASE_URL": "http://127.0.0.1:54321",
          "NEXT_PUBLIC_SUPABASE_ANON_KEY": "<anon-key>",
          "SUPABASE_SERVICE_ROLE_KEY": "<service-role-key>",
          "DATABASE_URL": "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
          "APP_URL": "http://127.0.0.1:3000"
        }
      }
    }
  }
}
```

The CLI does the same thing without editing the file:

```sh
opencode mcp add validationroom --env SUPABASE_URL=http://127.0.0.1:54321 -- npx -y validationroom mcp
```

From a checkout, build first and point the client at the built CLI instead of
`npx`: `node /path/to/validationroom/packages/cli/dist/cli.js mcp`.

## Settings

The MCP server reads the same settings as the CLI commands:

- `SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`) and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`, used for seeding only and never passed to plugins or models
- `DATABASE_URL`
- `APP_URL`, defaulting to `http://127.0.0.1:3000`
- `AI_GATEWAY_API_KEY`, or a key for at least one of `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `GOOGLE_GENERATIVE_AI_API_KEY`, for `vr_init` and the explanation. Two vendors are better. Without any key `vr_verify` still runs but has no hypotheses, explanation or fix prompts.

Each tool works on the folder the server was started in, unless you pass `app_dir`. The `app_dir` description gives that folder as an absolute path, and every error names the folder it used. When the Supabase settings aren't set, each call reads them from `supabase status` in the app's folder, and AI keys from `.env.local` or `.env` there. Started from your app's folder with local Supabase running, it usually needs no `-e` settings at all.

Before init or verify does anything, it checks in this order and stops at the first problem: whether the folder has a Supabase project (a `supabase/` folder or an `@supabase` package), whether there is a contract (verify only), and whether the Supabase CLI is installed, Docker is running and local Supabase is up. Each message says which one it was.

Every URL must be loopback. The runner refuses anything else.

## Example session

This is an example of the tool flow, not a recorded run.

```text
agent: vr_init { "purpose": "Staff claim expenses and managers approve them",
                 "never": ["a member of staff sees someone else's expenses",
                           "staff approve their own claims"] }
server: Init is waiting for an answer.
        Question q_public_profiles_keep: Keep the private rule on public.profiles?
        Options: yes / no
        Default: no

agent: vr_answer_question { "question_id": "q_public_profiles_keep", "answer": "yes" }
server: Init is waiting for an answer.
        Question q_expenses_owner: Which column links an expense to its owner?
        Options: user_id / id
        Default: user_id

agent: vr_answer_question { "question_id": "q_expenses_owner", "answer": "user_id" }
server: Init finished. The contract has been written.

agent: vr_verify { "contract": "validationroom.yaml" }
server: Results: 1 failed · 3 held · 0 not tested · 0 notes
        Exit code: 1.
        At least one rule is proven_fail. Read the report, fix the app, then verify again.

agent: vr_get_fix_prompts {}
server: One rule failed because persona B could read persona A's rows.
        ### expenses-owner-only
        Scope the select policy on public.expenses to auth.uid() = user_id.
```

## Status

The MCP layer is tested in-process with the MCP client SDK. The full Claude
Code run on the `isolation-broken` fixture, including the human confirmation
and the fix, has not been recorded yet: it needs a model key and a live Claude
Code session.
