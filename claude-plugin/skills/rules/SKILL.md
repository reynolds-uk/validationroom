---
name: rules
description: Drafts access rules for the user's web app, tests them with real requests as made-up users, and fixes what broke. Use when the user wants to know whether one user can see or change another user's data, asks for access rules or tests, or mentions validationroom.yaml.
---

# Test what one user can do to another's data

The access map mostly asks as a stranger. Rules also test signed-in users against each other.

1. Ask the user what the app is for, who uses it and what must never happen. Use their words.
2. Call `vr_doctor` and put right what it says is missing. On a Supabase app, `vr_start` starts a local copy of the database.
3. Call `vr_propose_rules` with the user's answers and no rules. It returns what a rule may say and what was found in the app.
4. Read the app's code, then call it again with the rules you suggest. On an app with its own sign-in and no Supabase, suggest `ownership` rules and pass `auth`: how a test user signs up and in, read from the code. The user agrees each one. If it returns a question, put it to the user and send their answer with `vr_answer_question`. Never answer for them.
5. If the test users can't sign in, because the app wants a confirmed email or uses Google or a hosted service, tell the user about supplying two test accounts or sessions: https://validationroom.com/docs/own-sign-in. Never ask them to paste a password or a session into the chat; those go in `.env.local`.
6. Call `vr_verify`. Requests to the running app decide each result.
7. For each rule that broke, call `vr_get_fix_prompts`, fix the app, and verify again. Don't weaken or remove a rule to make it pass.
8. Tell the user what broke, what held and what wasn't tested. A rule that held means the requests tried didn't get through. It doesn't mean the app has no other problems.

Without the tools, the same steps are `npx validationroom@latest init` and `verify` in a terminal.

If you also built this app, say so to the user: you may have missed the same thing twice. They can have a second AI company suggest rules by running `npx validationroom` and typing `/connect`.
