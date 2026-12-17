import Link from "next/link";
import type { Metadata } from "next";

import { CodeTabs } from "@/components/code-tabs";
import { JsonLd } from "@/components/json-ld";
import { TerminalDemo } from "@/components/terminal-demo";
import { REAL_APPS } from "@/lib/accuracy";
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
    "Find out if your app keeps private things private. Free, open-source tests for web apps built with Lovable, Claude Code, Cursor and similar tools. It works on any web app on your machine and goes deeper on Supabase apps, where test users try to read and change each other's data. You get a plain-English list of what got through, with the request that did it.",
  alternates: { canonical: "/" },
};

const terminalCode = `cd your-app
npx validationroom start
npx validationroom`;

const actionCode = `- uses: reynolds-uk/validationroom/action@v0
  with:
    contract: validationroom.yaml`;

const checkGroups = [
  {
    title: "Each user's data stays theirs",
    scope: "Supabase apps",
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
    title: "Your routes and pages",
    scope: "Any app",
    items: [
      "Routes that need a login refuse requests without one.",
      "On a Supabase app, a route that takes an id returns only the caller's own record, even when your server code reads with the service key.",
      "Webhook routes refuse a request with no signature or a wrong one.",
      "Debug, test and seed routes don't answer visitors who aren't signed in.",
      "A page or route doesn't show text you list as private to a visitor who isn't signed in.",
      "In an app with its own sign-in, a record one signed-in user makes can't be read, changed or deleted by another.",
    ],
  },
  {
    title: "Your keys",
    scope: "Any app",
    items: [
      "No secret key, such as the Supabase service-role key, is written into your code, and none sits in a script your running app serves to the browser.",
    ],
  },
  {
    title: "Your live site's encryption",
    scope: "Any website",
    items: [
      "It uses TLS 1.3 and refuses TLS 1.0 and 1.1.",
      "It offers post-quantum key exchange (X25519MLKEM768).",
    ],
    link: { href: "/pqc", label: "Check any site now, no setup" },
  },
  {
    title: "What you said must never happen",
    scope: "Any app; journeys with test users need Supabase",
    items: [
      "Journeys: checks in several steps, as different test users, for things one request can't show, such as a slot booked twice or a refund claimed twice. init proposes them from your answers.",
      "Your own checks in a few lines of YAML, as one request or a journey.",
    ],
    link: { href: `${GITHUB_URL}/blob/main/docs/checks.md`, label: "How checks and journeys work" },
  },
];

const found = [
  { value: REAL_APPS.rules, label: "rules tested with real requests", tone: "" },
  { value: REAL_APPS.failed, label: "rules failed: a request got through that the rule said shouldn't", tone: "text-[var(--proven-fail)]" },
  { value: REAL_APPS.held, label: "rules held", tone: "text-[var(--not-reproduced)]" },
  {
    value: REAL_APPS.secretKeys,
    label: "app had its Supabase service-role key committed to its public repo",
    tone: "text-[var(--proven-fail)]",
  },
];

const steps = [
  {
    title: "It reads your app",
    command: "init",
    text: "It reads your routes, and on a Supabase app your tables and access rules, and tells you what it found in plain sentences. You say what the app is for, what must never happen and which routes a visitor may use. It drafts the rules the app should follow, such as “Staff can only see their own expenses”, and saves them in your repo for you to check.",
  },
  {
    title: "It tries to break in",
    command: "verify",
    text: "It sends real requests to your app on your own machine that try to break each rule, starting with calling every private route without signing in. On a Supabase app it also makes test users and test rows on a local copy, has them try to read each other's rows and change their own role, then deletes what it made. An AI model never decides a result.",
  },
  {
    title: "It shows you what got through",
    command: "passport",
    text: "Each failure names the request that got through and comes with a prompt you can give your AI builder to fix it. A rule that held names the routes it was tried on. The run also lists every way into your data it found and what it couldn't test. In GitHub Actions each result is signed and published, with a public page and a badge for your README.",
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
    "Any web app on your machine: its routes, the pages it shows to a visitor, its secret keys (in the code and in the scripts it serves) and its webhooks are tested, and the database tests are skipped when there is no Supabase project. Apps that use Supabase for sign-in, data and files get more. The database and storage checks work whatever the front end is; the API route checks read Next.js and TanStack Start apps. Every new contract also checks that no secret key, such as the Supabase service-role key, is written into the code or reaches the browser, and, where the app has them, that webhook routes refuse unsigned requests and debug routes need sign-in. Everything on this page, from the terminal, in GitHub Actions, and from coding agents through MCP. This site and an example app publish their results from every push.",
  ],
  [
    "New in 0.19",
    "Two signed-in test users on an app with its own sign-in and no Supabase. You say which requests sign a user up and in, and name the requests that make, read, change and delete a record. One made-up user makes a record and a second tries to read, change and delete it. What the first user sees afterwards decides the result. The session has to be a cookie for now, and sign-in that needs a confirmed email or a captcha stops the run with the reason. We test this on our own small app; we haven't yet run it against Better Auth, Auth.js or Clerk.",
  ],
  [
    "New in 0.18",
    "The GitHub Action runs on an app with no Supabase project, and its job summary says how many rules failed, held and couldn't be tested, and whether the database was tested. A workflow you can copy gives every commit a check called ValidationRoom, which can stop a merge in GitHub and a release on Vercel. validationroom export writes the result as an in-toto test-result statement for tools that read that format. A run says so when the contract has changed since the last one.",
  ],
  [
    "New in 0.17",
    "An app with no Supabase project is tested, not turned away. init reads the routes of a Node server by pattern, including a route that takes an id, asks which ones a visitor may use, and the new private_content rule checks that a page doesn't show text you list as private to someone who isn't signed in. A secret key in a script the running app serves is found, not only one in the code. You can say your app has one user, and the rules about one user reaching another's data are then not applicable. The receipt says whether a run was app-only. We ran it on one of our own apps with no database and fixed what that showed: a rule that held now names the routes it was tried on, and a project that holds several apps is told which folder to run in. 0.16 let a check call a server function in a newer Lovable app (TanStack Start). 0.15 made setup advice fit your machine: macOS, Windows or Linux. Since 0.14 every run ends with the ways into your data it found (tables, views, database functions, buckets, routes, server functions and actions) and how much of each a rule tests, including what it can't test yet, and init says what it found in your app, in plain words, before drafting any rule. 0.13 added tests for views, which can hand out rows that the tables' own rules keep private.",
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
    "Signing in to apps that keep the session in a token, and the two-user test run against Better Auth, Auth.js and Clerk apps. Drafting the server function checks for newer Lovable apps (TanStack Start) for you; today you write each one.",
  ],
  [
    "Not supported",
    "Two signed-in users on an app whose sign-in needs a confirmed email, a captcha or another company's sign-in, or that keeps the session in a token. Testing your live site, apart from the encryption check: everything else runs on a local copy.",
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
      "Supabase, Row Level Security, RLS testing, Next.js, Express, Node.js, access control, IDOR, broken access control, Lovable, Claude Code, Cursor, MCP, vibe coding",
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
            <p className="vr-eyebrow">Free and open source · For apps built with AI</p>
            <h1 className="vr-heading mt-4 text-[clamp(2.4rem,5.5vw,4rem)] font-semibold leading-[1.05]">
              Find out if your app keeps private things private.
            </h1>
            <p className="mt-5 max-w-[34rem] text-[17px] leading-7 text-[var(--muted)]">
              ValidationRoom works on any web app on your machine. It sends the requests a
              stranger would send and lists what got through, in plain English, with the request
              that did it. On a Supabase app it goes deeper: test users on a copy of your database
              try to read and change each other&rsquo;s data.
            </p>
            <p className="mt-4 max-w-[34rem] text-[15px] leading-6 text-[var(--muted)]">
              It runs on your own machine against a local copy of your app, so nothing touches
              your live site. No account is needed.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="#start" className="vr-btn vr-btn-primary">
                Try it
              </Link>
              <Link href="#how" className="vr-btn vr-btn-outline">
                What happens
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
              AI tools build apps that work, and a working app doesn&rsquo;t show what a stranger
              can reach. A route that should need a sign-in answers anyone, a page prints
              someone&rsquo;s details to a visitor, a key sits in a script the browser downloads.
              Nothing looks wrong when you use the app.
            </p>
            <p>
              In a Supabase app there is one more way in: the browser talks to the database
              directly, using a public key that is in your site&rsquo;s code. Row Level Security policies decide which rows each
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

      <section className="vr-section" aria-labelledby="found-heading">
        <div className="vr-container">
          <h2 id="found-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            What it found on {REAL_APPS.tried} real apps
          </h2>
          <p className="mt-3 max-w-[42rem] text-[17px] leading-7 text-[var(--muted)]">
            We ran it on {REAL_APPS.tried} public apps built with Lovable, all on Supabase.{" "}
            {REAL_APPS.ranEndToEnd} ran from start to finish.
          </p>
          <dl className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-4">
            {found.map((item) => (
              <div key={item.label} className="bg-[var(--bg)] p-6">
                <dd className={`vr-heading text-4xl font-semibold ${item.tone}`}>{item.value}</dd>
                <dt className="mt-2 text-[15px] leading-6 text-[var(--muted)]">{item.label}</dt>
              </div>
            ))}
          </dl>
          <p className="mt-4 max-w-[42rem] text-sm leading-6 text-[var(--muted)]">
            Another {REAL_APPS.notTested} rules couldn&rsquo;t be tested, and the run says why
            for each. The rules were drafted from each app&rsquo;s schema, and we haven&rsquo;t yet checked
            each failure with the app&rsquo;s owner, who is the one to judge it. We publish totals
            only and name no app.{" "}
            <Link href="/accuracy" className={linkClass}>
              See how the numbers were counted
            </Link>
            .
          </p>
        </div>
      </section>

      <section id="how" className="vr-section scroll-mt-20" aria-labelledby="how-heading">
        <div className="vr-container">
          <h2 id="how-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            What happens
          </h2>
          <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] lg:grid-cols-3">
            {steps.map((step) => (
              <li key={step.command} className="bg-[var(--bg)] p-6">
                <h3 className="font-semibold">{step.title}</h3>
                <p className="mt-3 text-[15px] leading-6 text-[var(--muted)]">{step.text}</p>
                <p className="mt-4 font-mono text-xs text-[var(--subtle)]">
                  validationroom {step.command}
                </p>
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

      <section className="vr-section" aria-labelledby="gate-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <h2 id="gate-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            Stop a release when a rule breaks
          </h2>
          <div className="space-y-4 text-[17px] leading-7 text-[var(--muted)]">
            <p>
              Run it once and you know where you stand today. Run it on every push and you find
              out the day a change breaks a rule. The GitHub Action gives each commit a check
              called ValidationRoom. It is red when a rule is broken, and the report names the
              request that got through.
            </p>
            <p>
              GitHub can refuse to merge a pull request while that check is red. Vercel can hold a
              production build back from your domain until it is green. Both are settings you
              turn on, and the guide has the steps and a workflow to copy.
            </p>
            <p className="text-sm">
              <a href={`${GITHUB_URL}/blob/main/docs/vercel.md`} rel="noreferrer noopener" className={linkClass}>
                Read the guide
              </a>
              {" · "}
              <a
                href={`${GITHUB_URL}/tree/main/examples/release-gate`}
                rel="noreferrer noopener"
                className={linkClass}
              >
                See the example
              </a>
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
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-[17px] leading-7 text-[var(--muted)]">
              <li>
                In your app&rsquo;s folder, run{" "}
                <code className="font-mono text-[15px]">npx validationroom start</code>. On a
                Supabase app it starts a local copy of your database from your migrations. On any
                other app it tells you to start your app.
              </li>
              <li>
                Run <code className="font-mono text-[15px]">npx validationroom</code>. It checks
                your setup and tells you what&rsquo;s missing.
              </li>
              <li>
                Type <code className="font-mono text-[15px]">/init</code> to draft the rules, then{" "}
                <code className="font-mono text-[15px]">/verify</code> to test them.
              </li>
            </ol>
            <p className="mt-4 text-[15px] leading-7 text-[var(--muted)]">
              You need Node 22 or later. On a Supabase app you also need Docker and the Supabase CLI.
              On any other app, start it with its usual command and run ValidationRoom next to it. An AI key is optional: without
              one, the rules are drafted from your database; with one (OpenRouter and OpenCode Zen
              have free models), the draft also covers your API routes.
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

      <section className="vr-section" aria-labelledby="checks-heading">
        <div className="vr-container">
          <h2 id="checks-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            What it checks
          </h2>
          <div className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] md:grid-cols-2">
            {checkGroups.map((group) => (
              <div key={group.title} className="bg-[var(--bg)] p-6">
                <h3 className="font-semibold">{group.title}</h3>
                <p className="mt-1 font-mono text-xs text-[var(--subtle)]">{group.scope}</p>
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
