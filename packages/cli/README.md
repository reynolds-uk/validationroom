# validationroom

Check that the users of your Supabase app (Lovable, Next.js and others) can't see each other's data.

ValidationRoom is for apps built with Lovable, Bolt, Claude Code, Cursor and similar tools. It reads your app, drafts the access rules it should follow as plain sentences, then creates test users on a local copy of the app and tries to break those rules, through the database and through your API routes. You get a plain-English list of what got through. A rule only fails when a real request breaks it: AI models help draft the rules but never decide a result.

It checks that one user can't read, change or delete another user's rows; that users can't change their own role, plan, price or credits; that visitors who aren't signed in can't read your tables; that storage files stay private; and that API routes refuse callers without a login and don't hand one user another's record. Every app also gets checks that no secret key is written into the code or reaches the browser, that webhook routes refuse unsigned requests, and that debug or test routes don't answer visitors who aren't signed in. It can also check a live site's TLS 1.3 and post-quantum key exchange.

## Quick start

In your app's folder:

```bash
npx validationroom map
```

It asks your running app who can reach what: which routes and pages answer a stranger and, on a Supabase app, whether one user is given another's rows. You tick what is meant to be open and it saves the answer in a file to commit. Run it after a change and it says what opened up. It needs no rules, AI key or account.

To test what a signed-in user can do to someone else's data as well:

```bash
npx validationroom start
npx validationroom
```

`start` starts local Supabase and builds its database from your migrations, working round the ones that don't replay on a fresh database. The second checks your setup and opens a session where you type `/init` to draft the rules and `/verify` to test them. You type the long name once: everything after that is a short slash command in the session. If you'd like a shorter name in your terminal, install it with `npm install -g validationroom` and type `vr` instead. You need Node 22 or later, Docker and the Supabase CLI. An AI key is optional: without one, the rules are drafted from the database schema; with one (OpenRouter and OpenCode Zen have free models), the draft also covers API routes.

In Claude Code, a plugin runs the map by itself after each change that matters, and tells Claude when something opened up:

```bash
claude plugin marketplace add reynolds-uk/validationroom
claude plugin install validationroom@validationroom
```

Other agents can use the MCP server: `npx -y validationroom mcp`.

It is also a GitHub Action (`reynolds-uk/validationroom/action@v0`) that runs on every push and publishes a signed record of each run.

## Links

- [Website and questions](https://validationroom.com)
- [Docs](https://validationroom.com/docs)
- [Source on GitHub](https://github.com/reynolds-uk/validationroom)

Developer preview. A passing run means the rules you set held at that commit, not that the app has no other problems. Apache-2.0.
