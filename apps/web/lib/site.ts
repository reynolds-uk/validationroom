// Facts about ValidationRoom that more than one page states: the homepage, the
// structured data search engines read, and /llms.txt for AI systems. Keeping
// them here means they can't drift apart. fixtures/registry.test.ts checks the
// version against the published CLI.

import { REAL_APPS } from "./accuracy";

export const SITE_URL = "https://validationroom.com";
export const GITHUB_URL = "https://github.com/reynolds-uk/validationroom";
export const NPM_URL = "https://www.npmjs.com/package/validationroom";
export const EXAMPLE_REPO_URL = "https://github.com/reynolds-uk/validationroom-example";
export const MCP_NAME = "io.github.reynolds-uk/validationroom";

export const VERSION = "0.27.0";

export const SITE_TITLE = "ValidationRoom: find out when your AI leaves your data open";

/** What shows under the title when somebody shares a link. Longer text is cut off in the middle. */
export const SHARE_TEXT =
  "It asks your app for its data as a stranger would, each time your AI changes it. Free, open source, and it runs on your own machine.";

/** One sentence that says what ValidationRoom is. Used as the site's description. */
export const SUMMARY =
  "ValidationRoom is a free, open-source tool that shows who can reach what in a web app built with AI, and says what opened up each time the app changes. It asks the running app for each route and page the way a stranger would, on your own machine, and you say what is meant to be open. Any coding agent can run the check after a change and gets the request that got through, and a GitHub Action does it on each pull request. It also tests rules you agree to with real requests, such as one signed-in user trying to read, change or delete what another made.";

export const MCP_COMMAND = "npx -y validationroom mcp";

export type Faq = {
  question: string;
  answer: string;
  /** For the homepage, which has room for a few sentences. */
  short?: string;
};

export const FAQS: Faq[] = [
  {
    question: "Do I need it?",
    short:
      "If other people can reach your app and it holds anything they shouldn't all see, yes. An app that only runs on your own computer, where nobody else can reach it, can wait until you put it online.",
    answer:
      "If other people can reach your app and it holds anything they shouldn't all see, yes. That could be customers' details, a private page or your own notes. AI coding tools can take out a check while changing something else, and you won't notice by using the app, because you're signed in. An app that only runs on your own computer, where nobody else can reach it, can wait until you put it online or share it.",
  },
  {
    question: "What is ValidationRoom?",
    answer:
      "A free, open-source tool that shows who can reach what in your web app, and what opened up since last time. It asks your running app for each route and page as a stranger would, and shows what answered. You say what is meant to be open, and it saves that in a file beside your code. It can also test rules you agree to, with test users who try to reach each other's data. It runs on your own machine, from any coding agent, and in GitHub Actions.",
  },
  {
    question: "Do I have to remember to run it?",
    answer:
      "No. Run `npx validationroom setup` once in your app's folder. It makes the first map, asks what is meant to be open, asks which coding agent you use and turns the check on there. In Claude Code, Cursor and Codex it then runs by itself when the agent finishes a change to server code, sign-in, migrations or access rules. When something opened up, the agent is told and carries on. Claude Code and Codex show you a line when nothing did; Cursor has nowhere to show one. Other agents are told to run it by a few lines in AGENTS.md, which they can forget, so add the GitHub Action as well. The check needs your app running, and setup asks whether it may start the app when it isn't.",
  },
  {
    question: "What is the access map?",
    answer:
      "A list of who can reach what in your app, made by asking it. One command, npx validationroom map, sends your local app a request for each route and page it finds, as a stranger, and shows which answered. You say which are meant to be open and it saves that in a file you commit. After a change it tells you what opened up. It needs no AI key, no rules and no account.",
  },
  {
    question: "Does this really happen?",
    short: `Yes. We ran it on ${REAL_APPS.tried} public apps, ${REAL_APPS.builtWithLovable} of them built with Lovable, and ${REAL_APPS.ranEndToEnd} ran from start to finish. In those, ${REAL_APPS.failed - REAL_APPS.secretKeys} rules let a request through that they said shouldn't get through. Some may be what the owner meant, and we name no app.`,
    answer: `Yes. We ran it on ${REAL_APPS.tried} public apps, ${REAL_APPS.builtWithLovable} of them built with Lovable, with rules drafted from each app's database. ${REAL_APPS.ranEndToEnd} ran from start to finish. Of the ${REAL_APPS.rules} rules tested in them, ${REAL_APPS.held} held, ${REAL_APPS.notTested} couldn't be tested and ${REAL_APPS.failed} failed. For ${REAL_APPS.failed - REAL_APPS.secretKeys} of those a request got through that the rule said shouldn't, and the other was a secret key in an app's public repo. Some may be what the owner meant, because we haven't asked them, and we name no app. validationroom.com/accuracy says how the numbers were counted.`,
  },
  {
    question: "Which coding agents does it work with?",
    short:
      "Any that can run a command. In Claude Code, Cursor and Codex the check runs by itself when the agent finishes. Copilot, Gemini CLI and others are told to run it by a few lines in the file they read. If you build in the browser with Lovable or Bolt, GitHub can check each change.",
    answer:
      "Any that can run a command: Cursor, Codex, GitHub Copilot, Gemini CLI, Windsurf, OpenCode, Claude Code and others. A paragraph in AGENTS.md, or the file your agent reads, tells it to run `npx validationroom map --check` after a change that matters. The command says what opened up and how to close it. Agents that support MCP can use the MCP server as well. In Claude Code, Cursor and Codex the check runs by itself after a change that matters, and `npx validationroom setup` turns it on. If you build in the browser with Lovable, Bolt or similar, connect the project to GitHub and the GitHub Action checks each change. validationroom.com/docs/agents has the steps.",
  },
  {
    question: "Does it work without Supabase?",
    answer:
      "Yes. The access map works on apps built with Next.js, React Router, SvelteKit, Nuxt, Astro, TanStack Start, NestJS, Express, Fastify, Hono and similar, and so do the tests of routes, pages, webhooks and secret keys. If the app has its own sign-in, two test users sign in through it and one tries to read, change and delete what the other made. `init` reads the app's code to draft that test and asks you first. The session can be a cookie or a token, and we test this against an app that uses Better Auth on every change. If people sign in with Google, a magic link or a hosted service, you can give it two test sessions instead. For an Express, Fastify, Hono, Koa or plain Node server it finds routes by reading the code, so it can miss some. What it can't do without Supabase is look in the database directly, and the receipt says so.",
  },
  {
    question: "Can it stop a bad release?",
    answer:
      "Yes. The GitHub Action runs on each push and pull request. Its check goes red when something is open that nobody has said should be, or when a rule breaks, and its comment on the pull request says which. GitHub can require that check before a merge, and Vercel can hold a production build back until it passes. You turn both on; docs/vercel.md has the steps. The check tests a copy of the app inside the GitHub job, never your live site.",
  },
  {
    question: "My app has one user. Is it any use?",
    answer:
      "Yes. Rules about one user reaching another's data have nothing to test when there is one user, so `init` asks whether more than one person signs in, and if you say no it marks those rules not applicable with that reason. What still applies is whether a stranger can reach anything: routes that should need a sign-in, pages that show your data to a visitor, secret keys in your code or in the scripts your app serves, and webhooks that accept unsigned requests.",
  },
  {
    question: "Who is it for?",
    short:
      "People who build web apps with an AI coding tool, and teams whose agents change code faster than anyone can check it. You don't need to be a security specialist. Results are plain sentences, with the words to give your AI to fix each one.",
    answer:
      "People building web apps with AI coding tools such as Cursor, Lovable, Codex, Copilot, Bolt or Claude Code, and teams whose agents change code faster than anyone can check it. You don't need to be a security specialist: results are plain sentences, with the words to give your AI to fix each one. It does the most on apps that use Supabase, and it works on other web apps too.",
  },
  {
    question: "How does it know what my app is meant to do?",
    answer:
      "It asks. `init` starts with three questions: what the app is for, who uses it, and what must never happen, such as one customer seeing another's orders or a slot being booked twice. Your answers are kept in the contract, and the AI models use them with your database schema, or your app's routes when there is no Supabase, to propose rules. Some of those are journeys: checks in several steps, as different test users, for things one request can't show. You read the rules before anything runs, and a rule only fails when a real request breaks it.",
  },
  {
    question: "Why would one user be able to see another user's data?",
    answer:
      "In a Supabase app the browser talks to the database directly, using a public key that is in your site's code. Row Level Security policies decide which rows each user gets back. If a policy is missing or too loose, the app still looks right when you use it, because the app only asks for your own rows, but anyone who sends their own request with that public key can ask for everyone's. ValidationRoom sends those requests on purpose, as test users, so you find out first.",
  },
  {
    question: "Does it work with Lovable apps?",
    answer:
      "Yes, for the database and storage checks. Lovable apps keep their data in Supabase, with the access policies in the repo's migrations, so once the GitHub repo is on your machine and `npx validationroom start` has built the database from them, ValidationRoom can test it, with or without an AI key. Many Lovable apps have migrations that `supabase start` can't replay on a fresh database; `validationroom start` works round them and says which tables, if any, may not match the live app. We've run it on 25 public Lovable apps: all 25 got a local copy and 22 ran from start to finish. For newer Lovable apps, built on TanStack Start, it reads the server routes in src/routes so the API route checks cover them too. It lists their server functions (createServerFn) too, and a check of your own can call one to see whether it answers a visitor.",
  },
  {
    question: "Does it touch my live site or real data?",
    short:
      "No. It asks a copy of your app on your own machine or in GitHub Actions, and refuses any address that isn't local. If your app's settings point at a hosted database, it sends the app nothing and tells you how to switch. It keeps the names of the fields that come back, never what was in them.",
    answer:
      "No. It runs against your app, and Supabase if the app uses it, on your own machine or in GitHub Actions, refuses any address that isn't local, and its tests act only on what they created. The access map sends your local app GET requests and keeps the names of the fields that come back, never a value. On a Supabase app it tries changes on a test row and undoes each one, and deletes its test users and rows at the end. On an app with its own sign-in, the test users it signs up, and any record a test couldn't delete, stay in your local copy, because it has no access to that database to remove them. Your app has to use the local copy too: if its settings point at your hosted database, the tests that go through the app don't run, and it tells you how to switch. The one exception is the encryption check, which makes ordinary TLS handshakes with the public address you give it. The trust page (validationroom.com/trust) sets out everything it touches, and `npx validationroom prompts` shows word for word what would be sent to an AI model.",
  },
  {
    question: "Do I need an AI key?",
    short:
      "No. The map never uses one, and testing never needs one, because no AI model decides a result. A key only helps with drafting rules, and your coding agent can do that without one.",
    answer:
      "No. The access map never uses one, and your coding agent can suggest the rules without one. Without either, init drafts the rules from your database schema alone: tables with a column holding the signed-in user's id, columns such as role or plan on those rows, and private storage buckets. Every app also gets the check that no secret key is written into the code or reaches the browser, and, where it has them, checks that webhook routes refuse unsigned requests and debug routes need sign-in. An AI key gives a fuller draft that also covers API routes and what the app is for. Google has a free tier, OpenRouter and OpenCode Zen have free models, and Anthropic and OpenAI keys work too; with keys from two vendors, the second checks the first one's rules. Testing the rules never needs a key, because no AI model decides a result.",
  },
  {
    question: "How is it different from the tests my coding agent writes?",
    short:
      "An agent that writes your app and then tests it is checking its own reading of what you asked for. ValidationRoom is a separate tool that tries what people shouldn't be able to do, and goes by what came back.",
    answer:
      "An agent that writes your app and then tests it is checking its own reading of what you asked for, and its tests mostly check that the intended journey works. ValidationRoom is a separate tool whose test users try what they shouldn't: reading another user's rows, calling a route with someone else's id, making themselves admin. It goes by what came back, and each run leaves a record tied to the commit that someone else can check.",
  },
  {
    question: "How is it different from Supabase's Security Advisor?",
    answer:
      "The Security Advisor reads your database settings and warns about patterns, such as a table with Row Level Security turned off. ValidationRoom makes real requests as test users and shows which ones got through, which also catches policies that are switched on but written too loosely. Its report includes the Advisor's notes as advice, never as failures, and shows the ones the Advisor calls errors up front.",
  },
  {
    question: "What doesn't it check?",
    short:
      "Your live site, Next.js server actions, Supabase edge functions, and other kinds of fault such as code injection or out-of-date packages. To test one signed-in user against another through your app's routes it needs rules you agree to. When it can't tell, it says not tested.",
    answer:
      "It never tests your live site, only a copy on your machine or in GitHub Actions. It doesn't test Next.js server actions or Supabase edge functions yet, and it doesn't look for other kinds of fault, such as code injection or out-of-date packages. The map asks your routes as a stranger, and on a Supabase app it also tries your tables as a second user; to test one signed-in user against another through your app you agree rules first. Sign-in with a captcha or through another company needs two test sessions from you. When it can't tell, it says not tested and never shows a pass. validationroom.com/plugins lists what it tests and what it doesn't yet.",
  },
  {
    question: "What does a passing run mean?",
    short:
      "That nothing was open that you hadn't agreed to, and every rule you wrote held, at that commit. It doesn't mean the app has no other problems, and it says nothing about your live site.",
    answer:
      "That every rule in your contract held when test users tried to break it, at that commit. It doesn't mean the app has no other problems, and it says nothing about your live site. A result goes out of date as soon as the code changes, and expires after 30 days.",
  },
  {
    question: "Does it have an MCP server?",
    answer: `Yes: npx -y validationroom mcp. An agent can use it to see who can reach what, suggest rules for you to agree, run them and fix what failed. It is listed in the MCP Registry as ${MCP_NAME}, and validationroom.com/docs/agents says where each agent keeps its settings.`,
  },
  {
    question: "Is it free?",
    short:
      "Yes, and open source under the Apache 2.0 licence. The only cost is any AI model you choose to use to draft rules.",
    answer:
      "Yes. The code is open source under the Apache 2.0 licence, and publishing results to the public log is free. The only cost is any AI model you choose to use to draft the rules.",
  },
];
