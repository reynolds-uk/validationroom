// Facts about ValidationRoom that more than one page states: the homepage, the
// structured data search engines read, and /llms.txt for AI systems. Keeping
// them here means they can't drift apart. fixtures/registry.test.ts checks the
// version against the published CLI.

export const SITE_URL = "https://validationroom.com";
export const GITHUB_URL = "https://github.com/reynolds-uk/validationroom";
export const NPM_URL = "https://www.npmjs.com/package/validationroom";
export const EXAMPLE_REPO_URL = "https://github.com/reynolds-uk/validationroom-example";
export const MCP_NAME = "io.github.reynolds-uk/validationroom";

export const VERSION = "0.7.0";
/** The version as the site prints it in running text. */
export const SHORT_VERSION = VERSION.split(".").slice(0, 2).join(".");

export const SITE_TITLE = "ValidationRoom: test your Supabase app's RLS and API access";

/** One sentence that says what ValidationRoom is. Used as the site's description. */
export const SUMMARY =
  "ValidationRoom is a free, open-source tool that checks whether the users of a Supabase app, such as one built with Lovable or Next.js, can reach each other's data or give themselves more access. It creates test users on a local copy of the app, tries to break its access rules through the database and its API routes, and reports what got through.";

export const MCP_COMMAND = "claude mcp add validationroom -- npx -y validationroom mcp";

export type Faq = { question: string; answer: string };

export const FAQS: Faq[] = [
  {
    question: "What is ValidationRoom?",
    answer:
      "A free, open-source command-line tool that tests whether the users of a Supabase app can reach each other's data or give themselves more access. It creates test users on a local copy of the app, tries what they shouldn't be able to do, and reports which of your access rules held and which didn't, in plain English.",
  },
  {
    question: "Who is it for?",
    answer:
      "People building apps with AI coding tools such as Lovable, Bolt, Claude Code, Cursor or Copilot, where the app keeps its data in Supabase. You don't need to be a security specialist: the rules and the results are written as plain sentences, and it tells you what to fix.",
  },
  {
    question: "Why would one user be able to see another user's data?",
    answer:
      "In a Supabase app the browser talks to the database directly, using a public key that is in your site's code. Row Level Security policies decide which rows each user gets back. If a policy is missing or too loose, the app still looks right when you use it, because the app only asks for your own rows, but anyone who sends their own request with that public key can ask for everyone's. ValidationRoom sends those requests on purpose, as test users, so you find out first.",
  },
  {
    question: "Does it work with Lovable apps?",
    answer:
      "Yes, for the database and storage checks. Lovable apps keep their data in Supabase, with the access policies in the repo's migrations, so once the GitHub repo is on your machine and `supabase start` has rebuilt the database, ValidationRoom can test it, with or without an AI key. We've run it on 25 public Lovable apps. Many couldn't rebuild their database from their own migrations at first; the setup check (`npx validationroom doctor`) says why and how to fix it. It doesn't yet read the server routes of newer Lovable apps (TanStack Start), so the API route checks don't apply to them.",
  },
  {
    question: "Does it touch my live site or real data?",
    answer:
      "No. It runs against Supabase on your own machine or in GitHub Actions, refuses any address that isn't local, and only acts on test rows it created itself, which it deletes at the end. Your app has to use the local copy too: if its settings point at your hosted database, the tests that go through the app don't run, and it tells you how to switch. The one exception is the encryption check, which makes ordinary TLS handshakes with the public address you give it.",
  },
  {
    question: "Do I need an AI key?",
    answer:
      "No. Without one, init drafts the rules from your database schema alone: tables with a column holding the signed-in user's id, columns such as role or plan on those rows, and private storage buckets. An AI key gives a fuller draft that also covers API routes and what the app is for. OpenRouter and OpenCode Zen have free models, and Anthropic, OpenAI and Google keys work too; with keys from two vendors, the second checks the first one's rules. Testing the rules never needs a key, because no AI model decides a result.",
  },
  {
    question: "How is it different from the tests my coding agent writes?",
    answer:
      "An agent that writes your app and then tests it is checking its own reading of what you asked for, and its tests mostly check that the intended journey works. ValidationRoom is a separate tool whose test users try what they shouldn't: reading another user's rows, calling a route with someone else's id, making themselves admin. Every result comes from a real request, and each run leaves a record tied to the commit that someone else can check.",
  },
  {
    question: "How is it different from Supabase's Security Advisor?",
    answer:
      "The Security Advisor reads your database settings and warns about patterns, such as a table with Row Level Security turned off. ValidationRoom makes real requests as test users and shows which ones got through, which also catches policies that are switched on but written too loosely. Its report includes the Advisor's notes as advice, never as failures.",
  },
  {
    question: "What does a passing run mean?",
    answer:
      "That every rule in your contract held when test users tried to break it, at that commit. It doesn't mean the app has no other problems, and it says nothing about your live site. A result goes out of date as soon as the code changes, and expires after 30 days.",
  },
  {
    question: "Can Claude Code or Cursor run it?",
    answer: `Yes, through its MCP server: ${MCP_COMMAND}. It is listed in the MCP Registry as ${MCP_NAME}. The agent can check your setup, run the checks, read the report and fix what failed.`,
  },
  {
    question: "Is it free?",
    answer:
      "Yes. The code is open source under the Apache 2.0 licence, and publishing results to the public log is free. The only cost is any AI model you choose to use to draft the rules.",
  },
];
