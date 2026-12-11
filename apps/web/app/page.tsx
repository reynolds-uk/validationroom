import Link from "next/link";
import type { Metadata } from "next";

import { CodeTabs } from "@/components/code-tabs";
import { TerminalDemo } from "@/components/terminal-demo";

export const metadata: Metadata = {
  title: { absolute: "ValidationRoom" },
  description:
    "Test that your app's users can only see their own data. ValidationRoom makes test users in a local copy of your Next.js and Supabase app, tries to reach each other's data and reports what got through. Free and open source.",
};

const GITHUB = "https://github.com/reynolds-uk/validationroom";

const terminalCode = `npx validationroom`;

const claudeCode = `claude mcp add validationroom -- npx -y validationroom mcp`;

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
      "Files in storage buckets can't be listed or downloaded by other users.",
    ],
  },
  {
    title: "Your API routes",
    items: [
      "Routes that need a login refuse requests without one.",
      "A route that takes an id returns only the caller's own record, even when your server code reads with the service key.",
    ],
  },
  {
    title: "Your live site's encryption",
    items: [
      "It uses TLS 1.3 and refuses TLS 1.0 and 1.1.",
      "It offers post-quantum key exchange (X25519MLKEM768).",
    ],
    link: { href: "/pqc", label: "Check any site now" },
  },
  {
    title: "Anything else you need",
    items: [
      "Write your own check in a few lines of YAML: one request as one test user, and what counts as a failure.",
    ],
    link: { href: `${GITHUB}/blob/main/docs/checks.md`, label: "How to write a check" },
  },
];

const differences = [
  {
    title: "It doesn't mark its own work",
    text: "A coding agent that writes your app and then tests it is checking its own reading of what you asked for. ValidationRoom is a separate tool, and every result comes from a real request. An AI model helps draft the rules; it never decides whether one held.",
  },
  {
    title: "It tries to break the rules",
    text: "An agent's tests mostly check that the intended journey works. ValidationRoom's test users try what they shouldn't: reading another user's rows, calling a route with someone else's id, making themselves admin.",
  },
  {
    title: "It leaves evidence",
    text: "Each run gives a receipt tied to the commit, signed in CI, on a public log, and out of date as soon as the code changes. You can show it to a client, an investor or an IT team. \u201cMy agent tested it\u201d is harder to show.",
  },
  {
    title: "It keeps checking",
    text: "The rules live in your repo and run on every push, so the prompt that quietly breaks one next month gets caught. Claude Code, Cursor and other agents can run it through MCP and fix what it finds.",
  },
];

const steps = [
  {
    command: "init",
    text: "Reads your app's tables, access policies and API routes. An AI model drafts the rules the app should follow, and you confirm them in validationroom.yaml.",
  },
  {
    command: "verify",
    text: "Creates test users and test rows in your local database, tries every rule, and lists what got through in plain English. A rule only fails if a real request breaks it; the AI never decides a result.",
  },
  {
    command: "passport",
    text: "Every run is added to the app's passport: where it stands now and every run before. Runs in CI are signed, and the passport gets a public page and a badge for your README.",
  },
];

const status = [
  [
    "Works now",
    "Next.js apps on Supabase. The checks above, the interactive session, AI-drafted rules (free models included), reports, the passport and the post-quantum check. The GitHub Action, with signed receipts and the public log: this site and a separate example app publish their results from every push to main. Tested against twelve sample apps, six with a planted flaw, on every commit.",
  ],
  [
    "Not tried outside our tests yet",
    "The MCP server inside Claude Code.",
  ],
  [
    "Being built next",
    "A run on a real Lovable app, with its TanStack Start routes. Checks for apps on plain Postgres (Neon, Drizzle, Better Auth) that enforce permissions in their own code. Starting a check from Lovable or Bolt, run in your own GitHub repo.",
  ],
  [
    "Not supported",
    "Apps that don't use Supabase, and testing anything other than the encryption of a live site. Every other check runs on a local copy. A Supabase app on another framework can run, with a note, but we haven't tested one yet.",
  ],
] as const;

export default function HomePage() {
  return (
    <>
      <section className="vr-hero-texture overflow-hidden border-b border-[var(--border)]">
        <div className="vr-container grid gap-10 py-16 sm:py-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div>
            <p className="vr-eyebrow">Open source · For apps built with AI</p>
            <h1 className="vr-heading mt-4 text-[clamp(2.4rem,5.5vw,4rem)] font-semibold leading-[1.05]">
              Test that your app&rsquo;s users can only see their own data.
            </h1>
            <p className="mt-5 max-w-[34rem] text-[17px] leading-7 text-[var(--muted)]">
              ValidationRoom makes test users in a local copy of your Next.js and Supabase app. They
              try to reach each other&rsquo;s data and to give themselves more access, through the
              database and your API routes, and it tells you what got through. It runs on every
              push and keeps a signed record of each run that anyone can check.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="#start" className="vr-btn vr-btn-primary">
                Get started
              </Link>
              <Link href="/pqc" className="vr-btn vr-btn-outline">
                Check a site&rsquo;s encryption
              </Link>
              <a href={GITHUB} rel="noreferrer noopener" className="vr-btn vr-btn-outline">
                GitHub
              </a>
            </div>
          </div>
          <div className="w-full min-w-0">
            <TerminalDemo />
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
                      <span className="text-[var(--not-reproduced)]">✓</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                {group.link === undefined ? null : (
                  <p className="mt-4 text-sm">
                    <Link
                      href={group.link.href}
                      className="underline underline-offset-4 hover:no-underline"
                    >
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
            Keep them. ValidationRoom checks something different, and works alongside the agent
            rather than instead of it.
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

      <section className="vr-section" aria-labelledby="how-heading">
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
              <Link
                href="/p/reynolds-uk/validationroom"
                className="underline underline-offset-4 hover:no-underline"
              >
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
              Run it in your app&rsquo;s folder. It checks your setup, tells you what&rsquo;s
              missing, then gives you a session where you type{" "}
              <code className="font-mono text-[15px]">/init</code> and{" "}
              <code className="font-mono text-[15px]">/verify</code>. It finds your local Supabase
              keys itself.
            </p>
            <p className="mt-4 text-[15px] leading-7 text-[var(--muted)]">
              You need Node 22 or later, Docker, the Supabase CLI and one AI key to draft the rules.
              OpenRouter and OpenCode Zen have free models; Anthropic, OpenAI and Google keys work
              too.
            </p>
            <p className="mt-4 text-sm">
              <Link href="/docs" className="underline underline-offset-4 hover:no-underline">
                Read the docs
              </Link>
            </p>
          </div>
          <div className="min-w-0">
            <CodeTabs
              tabs={[
                { id: "cli", label: "Terminal", code: terminalCode },
                { id: "claude", label: "Claude Code", code: claudeCode },
                { id: "action", label: "GitHub Action", code: actionCode },
              ]}
            />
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
              A developer preview, version 0.6. A passing run means the rules you wrote held at that
              commit. It doesn&rsquo;t mean the app has no other problems.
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
