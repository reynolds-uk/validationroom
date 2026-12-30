# Roadmap

What we plan to work on over the next year, roughly in order. Plans change as people use the tool; [CHANGELOG.md](CHANGELOG.md) records what actually shipped. Ideas and requests are welcome in [issues](https://github.com/reynolds-uk/validationroom/issues).

## Next

- Trying the access map with people outside the project, on their own apps, and fixing what trips them up.
- Running the ownership rule against Auth.js and Clerk apps. It is tested against Better Auth on every change, and two supplied sessions should cover the others, but we haven't tried it.
- The check running by itself in coding agents other than Claude Code, starting with Cursor and Codex. Any agent can run it today when it is told to.
- Live sessions in Cursor, Codex, Copilot and Gemini CLI. The commands and the MCP tools are tested on every push, but we have only run a live session in Claude Code.
- Running on a GitHub repository with no setup, for people who build with Lovable and similar tools and have never used a terminal.
- Starting a check from Lovable or Bolt, run in your own GitHub repository.
- More of the apps we tried in the wild running end to end, starting with the ones whose sign-up trigger needs a table that only exists in the live project.

## After that

- Server function checks for TanStack Start apps drafted for you and called with real input. A check you write can call one already, with no input, so a function that reads its input first is reported as not tested.
- Tests for Next.js server actions and Supabase edge functions. Both are found and listed today, and neither is tested.
- A ready-made test of one team or company against another, for apps where people share data inside one. Today the ready-made rules test one user against another.
- Checks drafted for database functions. They are found and listed today, and you write the check.
- Journeys proposed from more kinds of owner intent, and checked against more real apps.
- Keep test coverage where it is now (90% of statements and 80% of branches across all the tests, measured in CI on every push) and raise the branch coverage further.

## Within the year

- A second maintainer with admin access to GitHub and npm, so the project doesn't depend on one person.
- An independent security review, published with its findings.
- The OpenSSF Best Practices silver badge, then gold once the project has the outside contributors and reviews gold asks for.
