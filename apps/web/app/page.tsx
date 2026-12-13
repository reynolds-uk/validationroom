import Link from "next/link";
import type { Metadata } from "next";

import { CodeTabs } from "@/components/code-tabs";
import { JsonLd } from "@/components/json-ld";
import { TerminalDemo } from "@/components/terminal-demo";
import {
  FAQS,
  GITHUB_URL,
  MCP_COMMAND,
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
    "Free, open-source tests for Supabase apps built with Lovable, Claude Code, Cursor and similar tools. You say what the app must never do; test users on a local copy try to read each other's data, make themselves admin and break your rules, and you get a plain-English list of what got through, with a signed receipt.",
  alternates: { canonical: "/" },
};

const terminalCode = `npx validationroom`;

const actionCode = `- uses: reynolds-uk/validationroom/action@v0
  with:
    contract: validationroom.yaml`;

const checkGroups = [
  {
    title: "Each user's data stays theirs",
    items: [
      "One user can't read, change or delete another user's rows.",
      "Users can't change their own role, plan, price or credits.",
      "Visitors who aren't signed in can't read your tables.",
      "Tables only your server should touch can't be read by anyone else.",
      "Views don't show rows that the tables' own rules keep private.",
      "Files in storage buckets can't be listed or downloaded by other users.",
    ],
  },
  {
    title: "Your API routes",
    items: [
      "Routes that need a login refuse requests without one.",
      "A route that takes an id returns only the caller's own record, even when your server code reads with the service key.",
      "Webhook routes refuse a request with no signature or a wrong one.",
      "Debug, test and seed routes don't answer visitors who aren't signed in.",
    ],
  },
  {
    title: "Your keys",
    items: [
      "No secret key, such as the Supabase service-role key, is written into your code or reaches the browser.",
    ],
  },
  {
    title: "Your live site's encryption",
    items: [
      "It uses TLS 1.3 and refuses TLS 1.0 and 1.1.",
      "It offers post-quantum key exchange (X25519MLKEM768).",
    ],
    link: { href: "/pqc", label: "Check any site now, no setup" },
  },
  {
    title: "What you said must never happen",
    items: [
      "Journeys: checks in several steps, as different test users, for things one request can't show, such as a slot booked twice or a refund claimed twice. init proposes them from your answers.",
      "Your own checks in a few lines of YAML, as one request or a journey.",
    ],
    link: { href: `${GITHUB_URL}/blob/main/docs/checks.md`, label: "How checks and journeys work" },
  },
];

const steps = [
  {
    command: "init",
    text: "Asks what the app is for, who uses it and what must never happen. Then it reads your tables, access policies and API routes, and drafts the rules your app should follow as plain sentences, such as “Staff can only see their own expenses”. You check them, and they're saved to validationroom.yaml in your repo.",
  },
  {
    command: "verify",
    text: "Creates test users and test rows in your local Supabase, tries to break each rule, then deletes what it created. A rule only fails when a real request breaks it. An AI model helps write the rules but never decides a result.",
  },
  {
    command: "passport",
    text: "Keeps a record of every run. When it runs in GitHub Actions, each result is signed and published, with a public page and a badge for your README.",
  },
];

const differences = [
  {
    title: "It doesn't mark its own work",
    text: "A coding agent that writes your app and then tests it is checking its own reading of what you asked for. ValidationRoom is a separate tool, and every result comes from a real request.",
  },
  {
    title: "It tries to break the rules",
    text: "An agent's tests mostly check that the intended journey works. ValidationRoom's test users try what they shouldn't: reading another user's rows, calling a route with someone else's id, making themselves admin.",
  },
  {
    title: "It leaves evidence",
    text: "Each run gives a receipt tied to the commit, signed in CI and kept on a public log. You can show it to a client, an investor or an IT team, and it goes out of date as soon as the code changes.",
  },
  {
    title: "It keeps checking",
    text: "The rules live in your repo and run on every push, so a change next month that quietly breaks one gets caught. Claude Code, Cursor and other agents can run it through MCP and fix what it finds.",
  },
];

const status = [
  [
    "Works now",
    "Apps that use Supabase for sign-in, data and files. The database and storage checks work whatever the front end is; the API route checks read Next.js and TanStack Start apps. Every new contract also checks that no secret key, such as the Supabase service-role key, is written into the code or reaches the browser, and, where the app has them, that webhook routes refuse unsigned requests and debug routes need sign-in. Everything on this page, from the terminal, in GitHub Actions, and from coding agents through MCP. This site and an example app publish their results from every push.",
  ],
  [
    "New in 0.12",
    "A clearer terminal. Opened in a terminal, it shows its name in block letters, tells you what to do next after each step, and accepts commands however you type them. Results say in plain words what a test user managed to do. If you install it globally, it is also available as vr. 0.11 added checks every app gets: webhook routes must refuse unsigned requests, debug routes must not answer anonymous visitors, and no secret key may be written into the code or reach the browser.",
  ],
  [
    "Tried on real apps",
    "We ran it on 25 public Lovable apps, with rules drafted from each app's schema. validationroom start built a local copy of all 25, working round migrations that don't replay on a fresh database in 13 of them. 22 ran from start to finish, including 2 with no table tied to a user, which got the checks every app gets. In 3, Supabase couldn't create test users because the app's sign-up trigger fails on the local copy, in two of them because it needs a table that was made in the dashboard. One app had its service-role key committed to its public repo.",
  ],
  [
    "Not yet used outside our tests",
    "The MCP server inside Claude Code and Cursor. It passes our tests, but nobody has reported using it on their own app yet.",
  ],
  [
    "Being built next",
    "Reading the server functions of newer Lovable apps (TanStack Start); their server routes are read already. Apps on plain Postgres (Neon, Drizzle, Better Auth) that check permissions in their own code. Starting a check from Lovable or Bolt, run in your own GitHub repo.",
  ],
  [
    "Not supported",
    "Apps that don't use Supabase. Testing your live site, apart from the encryption check: everything else runs on a local copy.",
  ],
] as const;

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
      "Supabase, Row Level Security, RLS testing, Next.js, access control, IDOR, broken access control, Lovable, Claude Code, Cursor, MCP, vibe coding",
    publisher: { "@type": "Organization", name: "GIE Capital Limited", url: SITE_URL },
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((faq) => ({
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

      <section className="vr-hero-texture overflow-hidden border-b border-[var(--border)]">
        <div className="vr-container grid gap-10 py-16 sm:py-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div>
            <p className="vr-eyebrow">Free and open source · For apps built on Supabase</p>
            <h1 className="vr-heading mt-4 text-[clamp(2.4rem,5.5vw,4rem)] font-semibold leading-[1.05]">
              Test your AI-built app against what you meant it to do.
            </h1>
            <p className="mt-5 max-w-[34rem] text-[17px] leading-7 text-[var(--muted)]">
              Tell ValidationRoom what your app is for and what must never happen. It turns that,
              and your database, into rules, then creates test users on a local copy of the app and
              tries to break each one. A rule only fails when a real request breaks it, and each run
              leaves a receipt tied to that version of the app that anyone can check.
            </p>
            <p className="mt-4 max-w-[34rem] text-[15px] leading-6 text-[var(--muted)]">
              Today it covers apps built on Supabase with Lovable, Claude Code, Cursor and similar
              tools: who can see and change which data, and the journeys you describe.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="#start" className="vr-btn vr-btn-primary">
                Get started
              </Link>
              <Link href="#how" className="vr-btn vr-btn-outline">
                How it works
              </Link>
              <a href={GITHUB_URL} rel="noreferrer noopener" className="vr-btn vr-btn-outline">
                GitHub
              </a>
            </div>
          </div>
          <div className="w-full min-w-0">
            <TerminalDemo />
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="why-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <h2 id="why-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            Why this goes wrong
          </h2>
          <div className="space-y-4 text-[17px] leading-7 text-[var(--muted)]">
            <p>
              In a Supabase app, the browser talks to the database directly, using a public key
              that is in your site&rsquo;s code. Row Level Security policies decide which rows each
              user gets back.
            </p>
            <p>
              If a policy is missing or too loose, nothing looks wrong when you use the app. You
              only see your own data because the app only asks for yours. Anyone who sends their own
              request with that public key can ask for everyone&rsquo;s. ValidationRoom sends those
              requests on purpose, as test users, so you find out first.
            </p>
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="checks-heading">
        <div className="vr-container">
          <h2 id="checks-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            What it checks
          </h2>
          <div className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] md:grid-cols-2">
            {checkGroups.map((group) => (
              <div key={group.title} className="bg-[var(--bg)] p-6">
                <h3 className="font-semibold">{group.title}</h3>
                <ul className="mt-3 space-y-2 text-[15px] leading-6 text-[var(--muted)]">
                  {group.items.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span aria-hidden="true" className="text-[var(--not-reproduced)]">
                        ✓
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                {group.link === undefined ? null : (
                  <p className="mt-4 text-sm">
                    <Link href={group.link.href} className={linkClass}>
                      {group.link.label}
                    </Link>
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="vr-section scroll-mt-20" aria-labelledby="how-heading">
        <div className="vr-container">
          <h2 id="how-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            How it works
          </h2>
          <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] lg:grid-cols-3">
            {steps.map((step) => (
              <li key={step.command} className="bg-[var(--bg)] p-6">
                <p className="font-mono text-sm text-[var(--fg)]">
                  <span className="text-[var(--subtle)]">$ validationroom </span>
                  {step.command}
                </p>
                <p className="mt-3 text-[15px] leading-6 text-[var(--muted)]">{step.text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap items-center gap-4 text-sm text-[var(--muted)]">
            {/* This repo's own badge, exactly as its README shows it. */}
            <img src="/p/reynolds-uk/validationroom/badge.svg" alt="ValidationRoom passport badge" />
            <p>
              We run ValidationRoom on this site on every push and publish the result.{" "}
              <Link href="/p/reynolds-uk/validationroom" className={linkClass}>
                See its passport
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      <section id="start" className="vr-section scroll-mt-20" aria-labelledby="start-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="start-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              Try it
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-[var(--muted)]">
              In your app&rsquo;s folder, run{" "}
              <code className="font-mono text-[15px]">npx validationroom start</code>, which starts
              local Supabase and builds the database from your migrations, even ones that{" "}
              <code className="font-mono text-[15px]">supabase start</code> can&rsquo;t replay.
              Then run the command.
              It checks your setup, tells you what&rsquo;s missing, and opens a session where you
              type <code className="font-mono text-[15px]">/init</code> to draft the rules and{" "}
              <code className="font-mono text-[15px]">/verify</code> to test them. It finds your
              local Supabase keys itself.
            </p>
            <p className="mt-4 text-[15px] leading-7 text-[var(--muted)]">
              You need Node 22 or later, Docker and the Supabase CLI. An AI key is optional: without
              one, the rules are drafted from your database schema; with one (OpenRouter and OpenCode
              Zen have free models), the draft also covers your API routes.
            </p>
            <p className="mt-4 text-sm">
              <Link href="/docs" className={linkClass}>
                Read the docs
              </Link>
            </p>
          </div>
          <div className="min-w-0">
            <CodeTabs
              tabs={[
                { id: "cli", label: "Terminal", code: terminalCode },
                { id: "claude", label: "Claude Code", code: MCP_COMMAND },
                { id: "action", label: "GitHub Action", code: actionCode },
              ]}
            />
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="agent-heading">
        <div className="vr-container">
          <h2 id="agent-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            If your coding agent already writes tests
          </h2>
          <p className="mt-3 max-w-[42rem] text-[17px] leading-7 text-[var(--muted)]">
            Keep them. ValidationRoom checks something different, and works alongside the agent.
          </p>
          <div className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] md:grid-cols-2">
            {differences.map((item) => (
              <div key={item.title} className="bg-[var(--bg)] p-6">
                <h3 className="font-semibold">{item.title}</h3>
                <p className="mt-2 text-[15px] leading-6 text-[var(--muted)]">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="vr-section scroll-mt-20" aria-labelledby="faq-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <h2 id="faq-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            Questions
          </h2>
          <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {FAQS.map((faq) => (
              <details key={faq.question} className="group p-4">
                <summary className="cursor-pointer list-none text-[15px] font-medium text-[var(--fg)] [&::-webkit-details-marker]:hidden">
                  <span className="flex items-start justify-between gap-4">
                    <span>{faq.question}</span>
                    <span
                      aria-hidden="true"
                      className="text-[var(--subtle)] transition-transform group-open:rotate-45"
                    >
                      +
                    </span>
                  </span>
                </summary>
                <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="status-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="status-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              Where it is
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-[var(--muted)]">
              A developer preview, version {SHORT_VERSION}. Twelve sample apps, six of them with a
              planted flaw, check on every commit that it finds what it should and nothing more.
            </p>
          </div>
          <dl className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {status.map(([label, text]) => (
              <div key={label} className="grid gap-1 p-4 sm:grid-cols-[11rem_1fr] sm:gap-4">
                <dt className="text-sm font-medium text-[var(--fg)]">{label}</dt>
                <dd className="text-sm leading-6 text-[var(--muted)]">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
