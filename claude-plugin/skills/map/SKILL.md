---
name: map
description: Shows who can reach what in the user's web app by asking the running app, and says what opened up since last time. Use when the user asks what a stranger can see, whether their app's data is private, who can reach a route, page or table, or after changing routes, sign-in, middleware, database migrations or access rules.
---

# See who can reach what

ValidationRoom asks the running app for each route and page as a stranger, and on a Supabase app asks the local database whether someone else can read, add, change or delete a test user's row. Every change is undone. It sends only GET requests to the app, only on this machine, and needs no rules, AI key or account.

1. Make sure the app is running. If it isn't, start it with its own dev script in the background.
2. Call the `vr_map` tool, with `app_dir` when the app isn't in the current folder. If that tool isn't available, run `npx validationroom@latest map --json` in the app's folder.
3. Tell the user in plain words what a stranger can reach, what couldn't be told, and what wasn't asked. Lead with anything that opened up or holds people's details. Don't call the app secure or safe: the map only covers what it asked for.
4. The user decides what is meant to be open. `vr_map` asks them in a form when their client shows one, and its answer says what they ticked or that they closed it. Report that as it says. Otherwise ask them to run `npx validationroom map` in their own terminal and tick what should be open. Never edit `validationroom.map.json` yourself.
5. Offer to close anything else that is open. Check for the signed-in user on the server before any data is read. Hiding a link or a button closes nothing. Then run the map again to see that it's closed.
6. Suggest committing `validationroom.map.json`, so a change to who can reach what shows in review.

If it refuses because the app's settings point at a hosted database, don't work round it. Tell the user why: requests could reach real data. For a Supabase app, `npx validationroom start` and then `npx validationroom use-local` give it a local copy.
