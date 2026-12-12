# Roadmap

What we plan to work on over the next year, roughly in order. Plans change as people use the tool; [CHANGELOG.md](CHANGELOG.md) records what actually shipped. Ideas and requests are welcome in [issues](https://github.com/reynolds-uk/validationroom/issues).

## Next

- Checks for things an app does that its owner didn't ask for: tables and routes no rule covers reported as findings, webhooks that don't check signatures, and debug routes left switched on. Secret keys in the browser are checked already.
- A page where anyone can check a receipt without installing anything, with a plain summary of what it shows and what it doesn't.
- Running on a GitHub repository with no setup, for people who build with Lovable and similar tools and have never used a terminal.
- More of the apps we tried in the wild running end to end, starting with apps whose migrations don't rebuild cleanly.

## After that

- Server functions (createServerFn) in TanStack Start apps. Their server routes are read already.
- Plain Postgres apps, not only Supabase.
- Journeys proposed from more kinds of owner intent, and checked against more real apps.
- Keep test coverage where it is now (90% of statements and 80% of branches across all the tests, measured in CI on every push) and raise the branch coverage further.

## Within the year

- A second maintainer with admin access to GitHub and npm, so the project doesn't depend on one person.
- An independent security review, published with its findings.
- The OpenSSF Best Practices silver badge, then gold once the project has the outside contributors and reviews gold asks for.
