// Facts about ValidationRoom that more than one page states: the homepage, the
// structured data search engines read, and /llms.txt for AI systems. Keeping
// them here means they can't drift apart. fixtures/registry.test.ts checks the
// version against the published CLI.

export const SITE_URL = "https://validationroom.com";
export const GITHUB_URL = "https://github.com/reynolds-uk/validationroom";
export const NPM_URL = "https://www.npmjs.com/package/validationroom";
export const EXAMPLE_REPO_URL = "https://github.com/reynolds-uk/validationroom-example";
export const MCP_NAME = "io.github.reynolds-uk/validationroom";

export const VERSION = "0.22.0";
/** The version as the site prints it in running text. */
export const SHORT_VERSION = VERSION.split(".").slice(0, 2).join(".");

export const SITE_TITLE = "ValidationRoom: independent tests for apps built with AI";

/** One sentence that says what ValidationRoom is. Used as the site's description. */
export const SUMMARY =
  "ValidationRoom is a free, open-source tool that tests whether a web app built with AI, such as one made with Lovable or Claude Code, keeps private things private. You say what the app is for and what must never happen. It drafts rules from that and from the app's code, tries to break each rule with real requests to a copy of the app on your own machine, and reports what got through. On a Supabase app it also creates test users and tries the database and storage. Run in GitHub Actions, each result is signed and tied to the commit, so anyone can check it.";

export const MCP_COMMAND = "claude mcp add validationroom -- npx -y validationroom mcp";

export type Faq = { question: string; answer: string };

export const FAQS: Faq[] = [
  {
    question: "What is ValidationRoom?",
    answer:
      "A free, open-source command-line tool that tests whether a web app built with AI keeps private things private. It asks what the app is for and what must never happen, and drafts rules from your answers and the app's code. Then it sends real requests to a copy of the app on your machine and tries what a visitor shouldn't be able to do. On a Supabase app it also creates test users and tries to make them reach each other's data, give themselves more access, or do something twice that should only happen once. It reports which rules held and which didn't, in plain English.",
  },
  {
    question: "What is the access map?",
    answer:
      "A list of who can reach what in your app, made by asking it. One command, npx validationroom map, sends your local app a request for each route and page it finds, as a stranger, and shows which answered. You say which are meant to be open and it saves that in a file you commit. After a change it tells you what opened up. It needs no AI key, no rules and no account.",
  },
  {
    question: "Can it check my app while Claude Code works on it?",
    answer:
      "Yes, with the Claude Code plugin. When Claude finishes a turn that changed server code, sign-in, migrations or access rules, the plugin asks your running app who can reach what. If something opened up, Claude is told the request that got through and can fix it before it finishes. If the app isn't running, it says the change wasn't tested. Other coding agents can use the same tools through the MCP server.",
  },
  {
    question: "Does it work without Supabase?",
    answer:
      "Yes, in a smaller way. On an app with no Supabase project it skips the database tests, marks those rules not applicable with the reason, and tests the app's own routes, pages that shouldn't show private text to a visitor, webhook routes, secret keys in the code and in the scripts the running app serves, and the encryption of a public address, plus any check you write yourself. For an Express, Fastify or plain Node server it finds routes by reading the code for the calls that declare them, so the list can miss some, and you can add routes in the contract. The receipt records that it was an app-only run, so nobody reading it mistakes it for a database test. If the app has its own sign-in that sets a cookie, you can say how to sign in and it will test, with two made-up users, that one can't read, change or delete a record the other made.",
  },
  {
    question: "Can it stop a bad release?",
    answer:
      "Yes. The GitHub Action runs on every push and pull request and gives the commit a check, named after the job, that is red when a rule is broken. GitHub can require that check before a pull request merges. Vercel can hold a production build back from your domain until the check passes. Both are settings you turn on; the guide in docs/vercel.md has the steps and a workflow to copy. The check tests the app inside the GitHub job, with made-up data, and never your live site.",
  },
  {
    question: "My app has one user. Is it any use?",
    answer:
      "Yes. Rules about one user reaching another's data have nothing to test when there is one user, so `init` asks whether more than one person signs in, and if you say no it marks those rules not applicable with that reason. What still applies is whether a stranger can reach anything: routes that should need a sign-in, pages that show your data to a visitor, secret keys in your code or in the scripts your app serves, and webhooks that accept unsigned requests.",
  },
  {
    question: "Who is it for?",
    answer:
      "People building apps with AI coding tools such as Lovable, Bolt, Claude Code, Cursor or Copilot. It tests most on apps that use Supabase, and it also runs on other web apps. You don't need to be a security specialist: the rules and the results are written as plain sentences, and it tells you what to fix.",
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
    answer:
      "No. It runs against your app, and Supabase if the app uses it, on your own machine or in GitHub Actions, refuses any address that isn't local, and only acts on what it created itself. On a Supabase app it deletes its test users and rows at the end. On an app with its own sign-in, the two made-up users it signs up stay in your local copy, because it has no access to that database to remove them. Your app has to use the local copy too: if its settings point at your hosted database, the tests that go through the app don't run, and it tells you how to switch. The one exception is the encryption check, which makes ordinary TLS handshakes with the public address you give it. The trust page (validationroom.com/trust) sets out everything it touches, and `npx validationroom prompts` shows word for word what would be sent to an AI model.",
  },
  {
    question: "Do I need an AI key?",
    answer:
      "No. The access map never uses one, and a coding agent such as Claude Code can suggest the rules without one. Without either, init drafts the rules from your database schema alone: tables with a column holding the signed-in user's id, columns such as role or plan on those rows, and private storage buckets. Every app also gets the check that no secret key is written into the code or reaches the browser, and, where it has them, checks that webhook routes refuse unsigned requests and debug routes need sign-in. An AI key gives a fuller draft that also covers API routes and what the app is for. Google has a free tier, OpenRouter and OpenCode Zen have free models, and Anthropic and OpenAI keys work too; with keys from two vendors, the second checks the first one's rules. Testing the rules never needs a key, because no AI model decides a result.",
  },
  {
    question: "How is it different from the tests my coding agent writes?",
    answer:
      "An agent that writes your app and then tests it is checking its own reading of what you asked for, and its tests mostly check that the intended journey works. ValidationRoom is a separate tool whose test users try what they shouldn't: reading another user's rows, calling a route with someone else's id, making themselves admin. Every result comes from a real request, and each run leaves a record tied to the commit that someone else can check.",
  },
  {
    question: "How is it different from Supabase's Security Advisor?",
    answer:
      "The Security Advisor reads your database settings and warns about patterns, such as a table with Row Level Security turned off. ValidationRoom makes real requests as test users and shows which ones got through, which also catches policies that are switched on but written too loosely. Its report includes the Advisor's notes as advice, never as failures, and shows the ones the Advisor calls errors up front.",
  },
  {
    question: "What does a passing run mean?",
    answer:
      "That every rule in your contract held when test users tried to break it, at that commit. It doesn't mean the app has no other problems, and it says nothing about your live site. A result goes out of date as soon as the code changes, and expires after 30 days.",
  },
  {
    question: "Can Claude Code or Cursor run it?",
    answer: `Yes. Claude Code has a plugin (validationroom.com/docs/claude-code), and other agents can use the MCP server: ${MCP_COMMAND}. It is listed in the MCP Registry as ${MCP_NAME}. The agent can see who can reach what, suggest rules for you to agree, run them and fix what failed.`,
  },
  {
    question: "Is it free?",
    answer:
      "Yes. The code is open source under the Apache 2.0 licence, and publishing results to the public log is free. The only cost is any AI model you choose to use to draft the rules.",
  },
];
