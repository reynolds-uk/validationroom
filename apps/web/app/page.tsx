import Link from "next/link";
import type { Metadata } from "next";

import { CaughtExample } from "@/components/caught-example";
import { CodeBlock } from "@/components/code-block";
import { CodeTabs, type CodeTab } from "@/components/code-tabs";
import { DemoVideo } from "@/components/demo-video";
import { JsonLd } from "@/components/json-ld";
import { MapOutput } from "@/components/map-output";
import { REAL_APPS } from "@/lib/accuracy";
import {
  FAQS,
  GITHUB_URL,
  NPM_URL,
  SHORT_VERSION,
  SITE_TITLE,
  SITE_URL,
  SUMMARY,
  VERSION,
} from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description:
    "See who can reach what in your app, and what opened up each time your AI changes it. One command asks your running app as a stranger and shows what answers. Free and open source, for web apps built with any AI coding tool. It runs on your machine and needs no account and no AI key.",
  alternates: { canonical: "/" },
};

const mcpJson = `{
  "mcpServers": {
    "validationroom": {
      "command": "npx",
      "args": ["-y", "validationroom", "mcp"]
    }
  }
}`;

const agentTabs: CodeTab[] = [
  {
    id: "any",
    label: "Any agent",
    file: "AGENTS.md, or the file your agent reads",
    code: `After changing routes, sign-in or access rules, with the app
running, run:

  npx -y validationroom map --check

If it exits with 1, something is open that nobody agreed to.
Close it, or tell me which route it is and why it's open.
Don't edit validationroom.map.json.`,
  },
  { id: "cursor", label: "Cursor", file: ".cursor/mcp.json", code: mcpJson },
  { id: "codex", label: "Codex", code: "codex mcp add validationroom -- npx -y validationroom mcp" },
  { id: "copilot", label: "Copilot", file: ".mcp.json", code: mcpJson },
  { id: "gemini", label: "Gemini CLI", file: ".gemini/settings.json", code: mcpJson },
  {
    id: "claude",
    label: "Claude Code",
    code: `claude plugin marketplace add reynolds-uk/validationroom
claude plugin install validationroom@validationroom`,
  },
];

const actionYaml = `- uses: reynolds-uk/validationroom/action@v0
  with:
    install-command: npm ci
    app-start-command: npm run dev`;

const covers = [
  {
    title: "With one command, in any app",
    items: [
      "Every route and page it can find, asked without signing in.",
      "Secret keys in your code, or in a script the browser downloads.",
      "On Supabase, whether a table gives a test user's rows to a visitor or to another user.",
    ],
  },
  {
    title: "With rules you agree to",
    items: [
      "One signed-in user reading, changing or deleting what another made. On Supabase, one team or company reaching another's.",
      "On Supabase, other people's files, and a user changing their own role, plan or credits.",
      "Webhooks that accept a request with no signature, and debug routes left open.",
      "Things that take several steps, such as booking one slot twice.",
    ],
  },
  {
    title: "Not covered",
    items: [
      "Your live site. It only tests a copy on your machine or in GitHub Actions.",
      "Next.js server actions and Supabase edge functions.",
      "Sign-in with a captcha or through another company, unless you give it two test sessions.",
      "Other kinds of fault, such as code injection or out-of-date packages.",
    ],
  },
] as const;

// How the rules in the real-apps run came out, as one bar.
const parts = [
  { kind: "held", count: REAL_APPS.held },
  { kind: "failed", count: REAL_APPS.failed },
  { kind: "untested", count: REAL_APPS.notTested },
] as const;

// The homepage shows the questions most people ask first. The full list is in /llms.txt.
const HOME_QUESTIONS = new Set([
  "Who is it for?",
  "Does it touch my live site or real data?",
  "Do I need an AI key?",
  "What does a passing run mean?",
  "How is it different from the tests my coding agent writes?",
  "Is it free?",
]);
const HOME_FAQS = FAQS.filter((faq) => HOME_QUESTIONS.has(faq.question)).map((faq) => ({
  question: faq.question,
  answer: faq.short ?? faq.answer,
}));

const structuredData = [
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "ValidationRoom",
    description: SUMMARY,
    url: SITE_URL,
    applicationCategory: "DeveloperApplication",
    applicationSubCategory: "Access control testing",
    operatingSystem: "macOS, Linux, Windows (Node.js 22 or later)",
    softwareVersion: VERSION,
    license: "https://www.apache.org/licenses/LICENSE-2.0",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "GBP" },
    downloadUrl: NPM_URL,
    installUrl: NPM_URL,
    codeRepository: GITHUB_URL,
    sameAs: [GITHUB_URL, NPM_URL],
    keywords:
      "access map, coding agents, AGENTS.md, MCP server, Supabase, Row Level Security, RLS testing, Next.js, Express, Node.js, access control, IDOR, broken access control, Cursor, Codex, GitHub Copilot, Gemini CLI, Claude Code, Lovable, Bolt, vibe coding",
    publisher: { "@type": "Organization", name: "GIE Capital Limited", url: SITE_URL },
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: HOME_FAQS.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: { "@type": "Answer", text: faq.answer },
    })),
  },
];

export default function HomePage() {
  return (
    <>
      <JsonLd data={structuredData} />

      <section className="vr-container pb-14 pt-12 sm:pb-20 sm:pt-20">
        <h1 className="vr-title max-w-[17em]">
          See who can reach what in your app, each time your AI changes it.
        </h1>
        <div className="mt-7 max-w-[40rem]">
          <p className="text-[1.1875rem] leading-8 text-[var(--muted)]">
            ValidationRoom asks your running app the way a stranger would and shows you what
            answers. You say what is meant to be open. After that, when a change opens something
            else, you and your coding agent find out before it ships.
          </p>
          <div className="mt-7 max-w-[28rem]">
            <CodeBlock code="npx validationroom map" label="the command that makes the map" prompt />
          </div>
          <p className="mt-4 text-[var(--muted)]">
            Free and open source. It runs on your own machine, with no account and no AI key.{" "}
            <Link href="/docs" className="vr-link">
              Read the quick start
            </Link>
            , or <a href="#demo" className="vr-link">see it work first</a>.
          </p>
        </div>
      </section>

      <section className="vr-container" aria-label="An example">
        <CaughtExample />
      </section>

      <section id="demo" className="vr-container scroll-mt-8" aria-labelledby="demo-heading">
        <div className="vr-row">
          <div className="vr-side">
            <h2 id="demo-heading">See it on your machine</h2>
            <p>
              Run <code>npx validationroom demo</code> in any folder. It starts a copy of that notes
              app on your machine, takes the check out, shows what a stranger gets, and puts it back.
            </p>
            <p>
              It takes a few seconds. This is a recording of it, with pauses added so you can read.
            </p>
          </div>
          <DemoVideo />
        </div>
      </section>

      <section className="vr-container" aria-labelledby="run-heading">
        <div className="vr-row">
          <div className="vr-side">
            <h2 id="run-heading">Run it on your own app</h2>
            <p>
              Start your app, then run <code>npx validationroom map</code> in its folder. You need
              Node 22 or later.
            </p>
            <p>
              You tick what is meant to be open and it saves your answers beside your code. This is
              what it printed the first time on that notes app, cut short at the end.
            </p>
            <p>
              For a Supabase app&rsquo;s tables you also need Docker and the Supabase CLI.{" "}
              <Link href="/docs/supabase">How that works</Link>.
            </p>
          </div>
          <MapOutput />
        </div>
      </section>

      <section id="start" className="vr-container scroll-mt-8" aria-label="Checking each change">
        <div className="vr-row">
          <div className="vr-side">
            <h2>Have your coding agent check</h2>
            <p>
              Any agent that can run a command can check its own changes. Many can also use
              ValidationRoom as an MCP server. In Claude Code a plugin does it by itself, and there are
              hooks for Cursor and Codex. The others have to be told.
            </p>
            <p>
              <Link href="/docs/agents">Set up your agent</Link>
            </p>
          </div>
          <div className="min-w-0">
            <CodeTabs tabs={agentTabs} />
          </div>
        </div>
        <div className="vr-row">
          <div className="vr-side">
            <h2>Check every pull request</h2>
            <p>
              An agent can forget. The GitHub Action checks whoever wrote the code, and you can stop
              a merge or a Vercel release until it passes.
            </p>
            <p>
              <Link href="/docs/github-actions">Set up the Action</Link>
            </p>
          </div>
          <div className="min-w-0">
            <CodeBlock code={actionYaml} label="the step for your workflow" />
          </div>
        </div>
      </section>

      <section className="vr-container" aria-labelledby="covers-heading">
        <div className="vr-row">
          <div className="vr-side">
            <h2 id="covers-heading">What it looks at, and what it doesn&rsquo;t</h2>
            <p>
              It&rsquo;s live and free to use, at version {SHORT_VERSION}. Sample apps with planted
              flaws check on every commit that it finds what it should and nothing more.
            </p>
            <ul>
              <li>
                <Link href="/plugins">Everything it tests</Link>
              </li>
              <li>
                <Link href="/docs/compare">How it sits beside other tools</Link>
              </li>
              <li>
                <a href={`${GITHUB_URL}/blob/main/ROADMAP.md`} rel="noreferrer noopener">
                  What is next
                </a>
              </li>
            </ul>
          </div>
          <div className="vr-covers">
            {covers.map((group) => (
              <div key={group.title}>
                <h3>{group.title}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="vr-container" aria-labelledby="found-heading">
        <div className="vr-row">
          <div className="vr-side">
            <h2 id="found-heading">Tried on {REAL_APPS.tried} real apps</h2>
            <p>
              All public and on Supabase, and {REAL_APPS.builtWithLovable} of them built with Lovable. {REAL_APPS.ranEndToEnd} ran from start
              to finish. The rules came from each app&rsquo;s database, and each failure is for its
              owner to judge. We name no app.
            </p>
            <p>
              <Link href="/accuracy">How the numbers were counted</Link>
            </p>
          </div>
          <div>
            <div className="vr-bar" aria-hidden="true">
              {parts.map(({ kind, count }) => (
                <span key={kind} data-kind={kind} style={{ flexGrow: count }} />
              ))}
            </div>
            <table className="vr-counts">
              <caption className="sr-only">How {REAL_APPS.rules} rules came out</caption>
              <tbody>
                <tr>
                  <th scope="row">{REAL_APPS.held}</th>
                  <td>rules held. Nothing the test tried broke them.</td>
                </tr>
                <tr>
                  <th scope="row">{REAL_APPS.failed}</th>
                  <td>
                    failed. For {REAL_APPS.failed - REAL_APPS.secretKeys}, a request got through that
                    the rule said shouldn&rsquo;t. The other was a Supabase service-role key in an
                    app&rsquo;s public repo.
                  </td>
                </tr>
                <tr>
                  <th scope="row">{REAL_APPS.notTested}</th>
                  <td>couldn&rsquo;t be tested. Each one says why, and none is counted as a pass.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section id="faq" className="vr-container scroll-mt-8" aria-labelledby="faq-heading">
        <div className="vr-row">
          <div className="vr-side">
            <h2 id="faq-heading">Questions</h2>
          </div>
          <dl className="vr-questions">
            {HOME_FAQS.map((faq) => (
              <div key={faq.question}>
                <dt>{faq.question}</dt>
                <dd>{faq.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
