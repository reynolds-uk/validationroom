import Link from "next/link";
import type { Metadata } from "next";

import { BeforeAfter } from "@/components/before-after";
import { CodeBlock } from "@/components/code-block";
import { CodeTabs, type CodeTab } from "@/components/code-tabs";
import { HowItWorks } from "@/components/how-it-works";
import { JsonLd } from "@/components/json-ld";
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

const starts: {
  title: string;
  text: string;
  code: string | CodeTab[];
  docs: { href: string; label: string }[];
}[] = [
  {
    title: "In your terminal",
    text: "See where your app stands today. Start your app first, then run this in its folder.",
    code: "npx validationroom map",
    docs: [{ href: "/docs", label: "Quick start" }],
  },
  {
    title: "With your coding agent",
    text: "Any agent that can run a command can check its own changes. Many can also use ValidationRoom as an MCP server, and Claude Code has a plugin that checks by itself.",
    code: agentTabs,
    docs: [
      { href: "/docs/agents", label: "Set up your agent" },
      { href: "/docs/claude-code", label: "The Claude Code plugin" },
    ],
  },
  {
    title: "On each pull request",
    text: "Have the check go red, with a comment that says what opened, before anything is merged.",
    code: `- uses: reynolds-uk/validationroom/action@v0
  with:
    install-command: npm ci
    app-start-command: npm run dev`,
    docs: [{ href: "/docs/github-actions", label: "Setting up the GitHub Action" }],
  },
];

const checkGroups = [
  {
    title: "What a stranger can reach",
    scope: "The map covers this, in any app.",
    items: [
      "Every route and page it finds, asked without signing in.",
      "Whether a secret key is in your code or in a script the browser downloads.",
      "On a Supabase app, whether a table gives a test user's rows to a visitor or to another user.",
    ],
  },
  {
    title: "What one user can do to another",
    scope: "Rules you agree to, in apps with sign-in.",
    items: [
      "Reading, changing or deleting a record someone else made.",
      "On a Supabase app, other people's rows and files, and changing their own role, plan or credits.",
      "Things that take several steps, such as booking one slot twice.",
    ],
  },
  {
    title: "What answers when it shouldn't",
    scope: "Rules you agree to, in any app.",
    items: [
      "Routes that change something and don't ask who is calling.",
      "Webhooks that accept a request with no signature.",
      "Debug and test routes left open, and pages that show private text to a visitor.",
    ],
  },
];

// How the rules in the real-apps run came out, as one bar.
const parts = [
  { kind: "held", count: REAL_APPS.held },
  { kind: "failed", count: REAL_APPS.failed },
  { kind: "untested", count: REAL_APPS.notTested },
] as const;

const status = [
  [
    "Works now",
    "Any web app that runs on your machine: its routes, pages, secret keys and webhooks. Supabase apps get their tables, views and files tested too. Apps with their own sign-in can be tested with two signed-in users, by cookie or token, and we test that against Better Auth on every change. It runs in the terminal, in GitHub Actions, and from any coding agent that can run a command or use MCP.",
  ],
  [
    "Not yet",
    "It checks after each change by itself only in Claude Code. Other agents run the check when they are told to, which one paragraph in AGENTS.md does. It can't solve a captcha or sign in through another company, so for those apps you give it two test sessions. It doesn't test your live site, Next.js server actions or Supabase edge functions, and it doesn't look for other kinds of fault, such as code injection or out-of-date packages.",
  ],
] as const;

// The homepage shows the questions most people ask first. The full list is in /llms.txt.
const HOME_QUESTIONS = new Set([
  "Who is it for?",
  "Does it touch my live site or real data?",
  "Which coding agents does it work with?",
  "Does it work without Supabase?",
  "Do I need an AI key?",
  "What does a passing run mean?",
  "How is it different from the tests my coding agent writes?",
  "Is it free?",
]);
const HOME_FAQS = FAQS.filter((faq) => HOME_QUESTIONS.has(faq.question));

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

const linkClass = "underline underline-offset-4 hover:no-underline";

export default function HomePage() {
  return (
    <>
      <JsonLd data={structuredData} />

      <section className="vr-container pb-12 pt-12 sm:pb-16 sm:pt-20">
        <h1 className="vr-heading text-balance text-[clamp(2.4rem,5.6vw,4.25rem)] font-semibold leading-[1.04]">
          See who can reach what in your app, each time your AI changes it.
        </h1>
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
          <p className="max-w-[36rem] text-lg leading-8 text-[var(--muted)]">
            ValidationRoom asks your running app the way a stranger would and shows you what
            answers. You say what is meant to be open. After that, when a change opens something
            else, you and your coding agent find out before it ships.
          </p>
          <div>
            <CodeBlock code="npx validationroom map" label="the command that makes the map" prompt />
            <p className="mt-3 text-[15px] leading-6 text-[var(--muted)]">
              Free and open source. It runs on your own machine and never contacts your live site.
              No account and no AI key.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/docs" className="vr-btn vr-btn-primary">
                Read the quick start
              </Link>
              <a href={GITHUB_URL} rel="noreferrer noopener" className="vr-btn vr-btn-outline">
                View on GitHub
              </a>
            </div>
          </div>
        </div>
        <div className="mt-12 sm:mt-14">
          <BeforeAfter />
        </div>
      </section>

      <section className="vr-section" aria-labelledby="why-heading">
        <div className="vr-container">
          <h2 id="why-heading" className="vr-h2">
            Why this goes wrong
          </h2>
          <div className="mt-6 grid gap-x-16 gap-y-5 text-[17px] leading-7 text-[var(--muted)] lg:grid-cols-2">
            <p>
              AI tools build apps that work, and a working app doesn&rsquo;t show what a stranger
              can reach. A route that should need a sign-in answers anyone. A page prints
              someone&rsquo;s details to a visitor. A key sits in a script the browser downloads.
              Nothing looks wrong when you use the app.
            </p>
            <p>
              In a Supabase app the browser talks to the database directly, with a public key that
              is in your site&rsquo;s code. If an access rule is missing or too loose, anyone who
              sends their own request with that key can ask for everyone&rsquo;s data.
              ValidationRoom sends those requests on purpose, so you find out first.
            </p>
          </div>
        </div>
      </section>

      <section id="how" className="vr-section scroll-mt-8" aria-labelledby="how-heading">
        <div className="vr-container">
          <h2 id="how-heading" className="vr-h2">
            How it works
          </h2>
          <HowItWorks />
        </div>
      </section>

      <section className="vr-section" aria-labelledby="found-heading">
        <div className="vr-container">
          <h2 id="found-heading" className="vr-h2">
            What it found on {REAL_APPS.tried} real apps
          </h2>
          <p className="mt-4 max-w-[44rem] text-[17px] leading-7 text-[var(--muted)]">
            We ran it on {REAL_APPS.tried} public apps built with Lovable, all on Supabase.{" "}
            {REAL_APPS.ranEndToEnd} ran from start to finish, with {REAL_APPS.rules} rules between
            them.
          </p>
          <div className="vr-bar mt-8" aria-hidden="true">
            {parts.map(({ kind, count }) => (
              <span key={kind} data-kind={kind} style={{ flexGrow: count }} />
            ))}
          </div>
          <dl className="mt-6 grid gap-x-16 gap-y-6 text-[15px] leading-6 text-[var(--muted)] md:grid-cols-3">
            <div>
              <dt className="vr-key" data-kind="held">
                {REAL_APPS.held} held
              </dt>
              <dd className="mt-1.5">Nothing the test tried broke the rule.</dd>
            </div>
            <div>
              <dt className="vr-key" data-kind="failed">
                {REAL_APPS.failed} failed
              </dt>
              <dd className="mt-1.5">
                For {REAL_APPS.failed - REAL_APPS.secretKeys}, a request got through that the rule
                said shouldn&rsquo;t. The other was a Supabase service-role key in an app&rsquo;s
                public repo.
              </dd>
            </div>
            <div>
              <dt className="vr-key" data-kind="untested">
                {REAL_APPS.notTested} couldn&rsquo;t be tested
              </dt>
              <dd className="mt-1.5">Each one says why. None is counted as a pass.</dd>
            </div>
          </dl>
          <p className="mt-8 max-w-[44rem] text-[15px] leading-6 text-[var(--muted)]">
            The rules were drafted from each app&rsquo;s schema, and each failure is for the
            app&rsquo;s owner to judge. We name no app.{" "}
            <Link href="/accuracy" className={linkClass}>
              See how the numbers were counted
            </Link>
            .
          </p>
        </div>
      </section>

      <section id="start" className="vr-section scroll-mt-8" aria-labelledby="start-heading">
        <div className="vr-container">
          <h2 id="start-heading" className="vr-h2">
            Ways to start
          </h2>
          <div className="mt-8">
            {starts.map((start) => (
              <div
                key={start.title}
                className="grid gap-x-16 gap-y-5 border-t border-[var(--border)] py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]"
              >
                <div>
                  <h3 className="text-lg font-semibold">{start.title}</h3>
                  <p className="mt-2 text-[15px] leading-6 text-[var(--muted)]">{start.text}</p>
                  <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
                    {start.docs.map((doc) => (
                      <li key={doc.href}>
                        <Link href={doc.href} className={linkClass}>
                          {doc.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="min-w-0">
                  {typeof start.code === "string" ? (
                    <CodeBlock code={start.code} label={start.title.toLowerCase()} />
                  ) : (
                    <CodeTabs tabs={start.code} />
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className="max-w-[44rem] border-t border-transparent text-[15px] leading-6 text-[var(--muted)]">
            You need Node 22 or later and an app that runs on your machine. To cover a Supabase
            app&rsquo;s tables you also need Docker and the Supabase CLI, and{" "}
            <code className="font-mono text-[14px]">npx validationroom start</code> makes the local
            copy.
          </p>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="checks-heading">
        <div className="vr-container">
          <h2 id="checks-heading" className="vr-h2">
            What it checks
          </h2>
          <p className="mt-4 max-w-[44rem] text-[17px] leading-7 text-[var(--muted)]">
            You can also write rules of your own. The docs list{" "}
            <Link href="/docs/contract" className={linkClass}>
              every rule type
            </Link>{" "}
            and say{" "}
            <Link href="/docs/compare" className={linkClass}>
              where it fits beside other tools
            </Link>
            .
          </p>
          <div className="mt-10 grid gap-x-12 gap-y-10 md:grid-cols-3">
            {checkGroups.map((group) => (
              <div key={group.title} className="border-t-2 border-[var(--fg)] pt-5">
                <h3 className="text-lg font-semibold leading-6">{group.title}</h3>
                <p className="mt-1.5 text-[15px] leading-6 text-[var(--subtle)]">{group.scope}</p>
                <ul className="mt-4 divide-y divide-[var(--border)] text-[15px] leading-6 text-[var(--muted)]">
                  {group.items.map((item) => (
                    <li key={item} className="py-3">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="status-heading">
        <div className="vr-container">
          <h2 id="status-heading" className="vr-h2">
            Where it is
          </h2>
          <p className="mt-4 max-w-[44rem] text-[17px] leading-7 text-[var(--muted)]">
            A developer preview, version {SHORT_VERSION}. Sample apps with planted flaws check on
            every commit that it finds what it should and nothing more. We also run it on this site,
            and{" "}
            <Link href="/p/reynolds-uk/validationroom" className={linkClass}>
              publish every result
            </Link>
            .
          </p>
          <dl className="mt-10 grid gap-x-16 gap-y-8 lg:grid-cols-2">
            {status.map(([label, text]) => (
              <div key={label}>
                <dt className="text-lg font-semibold">{label}</dt>
                <dd className="mt-2 text-[15px] leading-7 text-[var(--muted)]">{text}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
            <li>
              <a href={`${GITHUB_URL}/blob/main/CHANGELOG.md`} rel="noreferrer noopener" className={linkClass}>
                What changed in each version
              </a>
            </li>
            <li>
              <a href={`${GITHUB_URL}/blob/main/ROADMAP.md`} rel="noreferrer noopener" className={linkClass}>
                What is next
              </a>
            </li>
          </ul>
        </div>
      </section>

      <section id="faq" className="vr-section scroll-mt-8" aria-labelledby="faq-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:gap-16">
          <h2 id="faq-heading" className="vr-h2">
            Questions
          </h2>
          <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {HOME_FAQS.map((faq) => (
              <details key={faq.question} className="group">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-4 py-4 text-[17px] font-medium leading-7 [&::-webkit-details-marker]:hidden">
                  <span>{faq.question}</span>
                  <span
                    aria-hidden="true"
                    className="text-[var(--subtle)] transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="max-w-[44rem] pb-5 text-[15px] leading-7 text-[var(--muted)]">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
