# Listings

Where ValidationRoom is listed, and how to list it. Each of these needs the
owner's own account, so they're done by hand from these notes.

## Official MCP Registry

`server.json` in the repo root describes the MCP server. The npm package
`validationroom` carries the matching `mcpName` (`io.github.reynolds-uk/validationroom`),
which is how the registry checks that the package belongs to this repo. Once the
version in `server.json` is on npm:

```bash
brew install mcp-publisher
cd ~/Code/validationroom
mcp-publisher login github
mcp-publisher publish
```

`docs/release.md` repeats the last two commands for each release.

## Supabase partner programme

Apply at https://supabase.com/partners (the form says it takes about five
minutes; Supabase says reviews usually take a week). Suggested answers:

Product name: ValidationRoom

Website: https://validationroom.com

Category: Security / developer tools

What it does: ValidationRoom tests that the users of a Supabase app can only see
and change their own data. It reads the app's schema, policies and API routes,
drafts the access rules the app should follow (which the owner confirms), then
starts the app and a local copy of its Supabase database, creates test users and
test rows, and tries to break each rule: reading another user's rows, calling a
route with someone else's id, changing their own role or plan. Every result comes
from a real request. Each run produces a receipt tied to the commit, signed in
GitHub Actions and recorded on a public log.

How it integrates with Supabase: it runs against a local Supabase started with the
Supabase CLI from the app's own migrations, so it never touches a hosted project
or real data. It wraps Supabase's splinter lints as advisory notes. It doesn't
need access to the customer's Supabase project.

Pricing: free and open source (Apache-2.0).

Links: https://github.com/reynolds-uk/validationroom and
https://www.npmjs.com/package/validationroom

## Claude and Cursor

After the MCP Registry listing, submit the MCP server to the Claude connector
directory and the Cursor marketplace. Both review submissions; neither is done yet.
