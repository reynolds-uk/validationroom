# With any coding agent

ValidationRoom works with any agent that can run a command: Cursor, Codex, GitHub Copilot, Gemini CLI,
Windsurf, OpenCode, Claude Code and others. One command sets it up. Run it in your app's folder, in a
terminal of your own:

```sh
npx validationroom setup
```

It makes the first [map](https://validationroom.com/docs/map), asks which coding agents you use, and turns the check on in each. The rest of
this page is what it does, for anybody who would rather do it themselves. If you do, make a map first with
`npx validationroom map` and commit the file it saves.

An agent has no terminal to answer questions in, so if one runs setup for you it has to name itself, as in
`npx validationroom setup --agent cursor`. You then say what is meant to be open with `npx validationroom map`.

## Tell it to check its changes

Add this to `AGENTS.md`, which many agents read, or to the file yours reads, such as `CLAUDE.md`,
`GEMINI.md` or `.github/copilot-instructions.md`:

```text
## Who can reach what

After changing routes, sign-in, middleware, migrations or
access rules, with the app running and reloaded, run:

    npx -y validationroom map --check --json

- Exit code 0: nothing is open that shouldn't be.
- Exit code 1: something is open that nobody agreed to.
  "opened", "open_unconfirmed" and "secrets" name it, and
  "fix" says how to close it. Close it and run this again,
  or tell me which route it is and why it should be open.
- "gives_more" names routes that are open on purpose and now
  give new fields. If I didn't ask for that, take them out.
- Exit code 2: the app couldn't be asked. Say so, and don't
  call the change tested.

Don't edit validationroom.map.json. I decide what is meant
to be open.
```

The check sends `GET` requests to your app on this machine and saves nothing. On a Supabase app it also
tries changes to a test row in your local database, and undoes them. It needs no AI key.
An agent can forget an instruction, so add the [GitHub Action](https://validationroom.com/docs/github-actions)
as well: it checks every pull request, whoever wrote it.

## Or just ask it

| Say | What it does |
| --- | --- |
| "What can a stranger see in this app? Use ValidationRoom." | Runs `map` and tells you what is open |
| "Did that last change open anything up?" | Runs `map --check` and compares with the map you agreed |
| "Can one user read or change what another user made? Test it with ValidationRoom." | Drafts rules for you to agree, then tests them as two made-up users |
| "Close what ValidationRoom found, then check it again." | Fixes the code and asks the app again |

If your agent hasn't come across ValidationRoom, tell it the command is `npx validationroom`.

## Have it run by itself

An agent that has to remember will sometimes forget. These run the check when the agent finishes a change
to server code, sign-in, migrations or access rules, and tell it what opened up.

| Agent | How |
| --- | --- |
| Claude Code | [The plugin](https://validationroom.com/docs/claude-code) |
| Cursor | `npx validationroom hooks cursor` in your project |
| Codex | `npx validationroom hooks codex` in your project, then type `/hooks` in Codex and allow it |

For Cursor and Codex this adds two entries to `.cursor/hooks.json` or `.codex/hooks.json` and leaves the rest
of the file alone. Make a map first, with `npx validationroom map`. To move to a newer version, run the
command again. To take it out, add `--remove`.

Cursor has no place for a hook to show you a line, so there you only hear from it when something opened up.

If the app isn't running, the change is checked after a later turn, once it is. `setup` asks whether
ValidationRoom may start the app for a check and stop it again. Your answer is kept on your machine, in
`~/.config/validationroom/may-start.json`, and not in the project. If the app's start script changes, it
isn't started until you have agreed again.

We built these from each company's documentation and tested them with the messages it describes. We haven't
yet run a live session in either. If yours doesn't work, [tell us](https://github.com/reynolds-uk/validationroom/issues).

## If you build in the browser

Lovable, Bolt, v0 and similar tools build the app in the browser or on their own servers, where this can't run. Connect the
project to a GitHub repository. The [GitHub Action](https://validationroom.com/docs/github-actions) then checks
each change, or you can clone it and run `npx validationroom map` on your machine. Either way you get the
words to paste back to the tool.

## Add the MCP server

`npx -y validationroom mcp` starts an MCP server over stdio. With it an agent can also suggest rules, test one
user against another and read what to fix. In an agent whose app can show a form, you are asked there what
is meant to be open.

Most agents take the same settings:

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

| Agent | Where it goes |
| --- | --- |
| Cursor | `.cursor/mcp.json` in the project, or `~/.cursor/mcp.json` for every project |
| GitHub Copilot in VS Code | `.mcp.json` in the project. An older VS Code reads `.vscode/mcp.json`, with `servers` in place of `mcpServers` |
| Gemini CLI | `.gemini/settings.json` in the project, or `~/.gemini/settings.json` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Codex | Run `codex mcp add validationroom -- npx -y validationroom mcp` |
| Claude Code | [The plugin](https://validationroom.com/docs/claude-code) includes it. For the tools alone, run `claude mcp add validationroom -- npx -y validationroom mcp` |

OpenCode uses its own form, in `opencode.json`:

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

These come from each agent's own documentation, which can change. Another agent with MCP support needs the
same command: `npx -y validationroom mcp`.

Start your app before you ask for a map, and for a Supabase app run `npx validationroom start` first. The
server finds the app's address and the local Supabase settings itself. On an app with no Supabase, the agent
should carry on: the database tests are skipped and the app's own routes are tested.

From a checkout, build first and use `node /path/to/validationroom/packages/cli/dist/cli.js mcp` in place of
`npx`.

## The tools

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
          Make each one check for a signed-in user on the server before it reads any data.
          Answer 401 when there isn't one.
          Then call vr_map again.
```

## What we have tried

The tools are tested with the MCP client library, and the check is tested against a running app on every
push. The Claude Code plugin has also been run in a live session on one of our own apps. We haven't run a
live session in the other agents yet. If one doesn't work for you, please
[tell us](https://github.com/reynolds-uk/validationroom/issues).
