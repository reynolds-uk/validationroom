import Link from "next/link";
import type { Metadata } from "next";

import { CodeTabs } from "@/components/code-tabs";
import { TerminalDemo } from "@/components/terminal-demo";
import { ReceiptView } from "@/components/receipt-view";
import { sampleReceipt, sampleReceiptId, sampleRuleText } from "@/lib/sample-receipt";

export const metadata: Metadata = {
  title: { absolute: "ValidationRoom" },
  description:
    "ValidationRoom creates test users, tries to read and change each other's data, and records what happened in a signed receipt. Open source.",
};

const cliCode = `npx validationroom`;

const claudeCode = `claude mcp add validationroom -- npx -y validationroom mcp`;

const actionCode = `- uses: reynolds-uk/validationroom/action@v0
  with:
    contract: validationroom.yaml`;

const checks = [
  {
    type: "isolation",
    text: "One user can't read, change or delete another user's rows in a table.",
  },
  {
    type: "role_access",
    text: "A role such as admin can do what the rule allows, and nobody else can.",
  },
  {
    type: "private",
    text: "Visitors who aren't signed in can't read the tables you name. It can also check that signed-in users can't either, for tables only your server should touch.",
  },
  {
    type: "storage_private",
    text: "Files in a Supabase storage bucket can't be listed or downloaded by other users.",
  },
  {
    type: "route_isolation",
    text: "Your app's own routes only return the caller's rows. Test user B asks for test user A's record by id, which catches server code that reads with the service key.",
  },
  {
    type: "check",
    text: "Your own checks, written in a few lines of YAML: one request as one test user, and what would count as a failure.",
  },
  {
    type: "tls",
    text: "Your live site uses TLS 1.3, refuses TLS 1.0 and 1.1, and offers post-quantum key exchange if you require it. Ordinary handshakes only, the same a browser makes.",
  },
  {
    type: "route_auth",
    text: "Your Next.js API routes refuse requests from people who aren't signed in.",
  },
];

const status = [
  ["Works now", "The CLI on npm with an interactive session, the checks above, AI-drafted rules from one or more model vendors (free ones included), reports, receipts, policy and the local passport. Tested on ten sample apps with planted flaws in CI."],
  ["Not tested yet", "Picking a repo from GitHub, free models against their live services, the MCP server inside a real Claude Code session, Sigstore signing in a real CI run, and the GitHub Action outside this repo."],
  ["Not live yet", "The public receipt log is built but not switched on, so public passports and badges show the example only. Stacks other than Next.js with Supabase aren't supported."],
] as const;

const pluginCode = `import type { ProbePlugin } from "@validationroom/core";

export const plugin: ProbePlugin = {
  id: "acme/expenses-isolation",
  version: "0.1.0",
  handles: ["isolation"],
  permissions: { targets: ["supabase-rest"], needsServiceRole: false },

  plan(rule) {
    // one ProbeCase per persona and operation
  },

  async run(probe, ctx) {
    // ctx.personas[probe.persona] has a scoped session, never a raw key
  },

  judge(rule, observations) {
    // pure and deterministic: the only place an outcome is set
  },
};`;

const steps = [
  {
    label: "discover",
    text: "Reads tables, RLS policies, storage buckets and API routes from the app running on your machine.",
  },
  {
    label: "confirm rules",
    text: "AI models propose rules. Where they disagree, or only one suggests a rule, you are asked. You confirm the contract.",
  },
  {
    label: "probe with test users",
    text: "Deterministic plugins create test users and marked rows, then try each read, write and delete.",
  },
  {
    label: "receipt and passport",
    text: "Outcomes and evidence, signed in CI, bound to that commit and expiring after 30 days. The run is added to the app's passport.",
  },
];

export default function HomePage() {
  return (
    <>
      <section className="vr-hero-texture overflow-hidden border-b border-[var(--border)]">
        <div className="vr-container grid gap-10 py-16 sm:py-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div>
            <p className="vr-eyebrow">Developer preview · Open source · Apache-2.0</p>
            <h1 className="vr-heading mt-4 text-[clamp(2.5rem,6vw,4.25rem)] font-semibold leading-[1.05]">
              Test what your AI built, and keep a record anyone can check.
            </h1>
            <p className="mt-5 max-w-[34rem] text-[17px] leading-7 text-[var(--muted)]">
              ValidationRoom makes test users in a local copy of your app and tries to reach each
              other&rsquo;s data, through the database and through your own routes. Every run is
              signed and added to the app&rsquo;s passport: what was tested, what held, what
              didn&rsquo;t, and where it stands now.
            </p>
            <p className="mt-4 text-sm text-[var(--subtle)]">
              Next.js and Supabase apps · runs on your machine or in CI, never against a live site
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="#start" className="vr-btn vr-btn-primary">
                Try it
              </Link>
              <Link href="/docs" className="vr-btn vr-btn-outline">
                Docs
              </Link>
              <a
                href="https://github.com/reynolds-uk/validationroom"
                rel="noreferrer noopener"
                className="vr-btn vr-btn-outline"
              >
                GitHub
              </a>
            </div>
          </div>

          <div className="w-full min-w-0">
            <TerminalDemo />
          </div>
        </div>
      </section>

      <section className="border-b border-[var(--border)]" aria-label="Post-quantum check">
        <div className="vr-container flex flex-col gap-3 py-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[15px] text-[var(--muted)]">
            <span className="font-medium text-[var(--fg)]">New:</span> check whether a live site
            offers post-quantum key exchange. Free, no setup:{" "}
            <code className="font-mono text-[14px]">npx validationroom pqc your-app.com</code>
          </p>
          <Link href="/pqc" className="vr-btn vr-btn-outline shrink-0">
            Check a site
          </Link>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="why-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <h2 id="why-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            Why it exists
          </h2>
          <div className="max-w-[46rem] space-y-4 text-[17px] leading-7 text-[var(--muted)]">
            <p>
              The model that wrote your app often reviews it too. That is not an independent check,
              and reading code does not show what a request actually returns.
            </p>
            <p>
              ValidationRoom asks AI models what to test, ideally from more than one vendor, but a
              rule only fails when a probe reproduces the failure. The rules live in a contract you confirm,
              so a later run tests the same things.
            </p>
            <p>
              Each run leaves a receipt that names the commit, the rules, the plugins and the models
              used. The signature shows which CI workflow produced it and that nobody has changed it
              since. It does not prove the app is free of problems.
            </p>
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="how-heading">
        <div className="vr-container">
          <h2 id="how-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            How a run works
          </h2>
          <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step.label} className="bg-[var(--bg)] p-5">
                <p className="font-mono text-sm text-[var(--fg)]">
                  <span className="text-[var(--subtle)]">{String(index + 1).padStart(2, "0")}</span>{" "}
                  {step.label}
                </p>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="checks-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="checks-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              What it checks
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-[var(--muted)]">
              Each rule in your contract has one of eight types. A rule fails only when a test user
              actually gets something they shouldn&rsquo;t.
            </p>
          </div>
          <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {checks.map((check) => (
              <li key={check.type} className="grid gap-1 p-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
                <code className="font-mono text-sm text-[var(--fg)]">{check.type}</code>
                <span className="text-sm leading-6 text-[var(--muted)]">{check.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="start" className="vr-section scroll-mt-20" aria-labelledby="start-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="start-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              Try it on your app
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-[var(--muted)]">
              Run it in your app&rsquo;s folder, or anywhere and pick a repo with{" "}
              <code className="font-mono text-[15px]">/repos</code>. It checks your setup, then
              gives you a session with commands: <code className="font-mono text-[15px]">/init</code>{" "}
              drafts the rules for you to confirm, <code className="font-mono text-[15px]">/verify</code>{" "}
              runs the checks, <code className="font-mono text-[15px]">/connect</code> adds an AI
              key and <code className="font-mono text-[15px]">/models</code> shows which models are
              in use. It finds the local Supabase URL and keys itself.
            </p>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
              In Claude Code, add the MCP server and ask it to check that users can only see their
              own data. In CI, the GitHub Action runs verify on each push.
            </p>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
              You need Node 22 or later, Docker (Docker Desktop or OrbStack), the Supabase CLI and
              one AI key. OpenRouter and OpenCode Zen have free models; Anthropic, OpenAI and
              Google work too. Keys from two vendors are better, so one model checks the
              other&rsquo;s rules. The models only suggest what to test; a result comes from what
              the test requests actually returned.
            </p>
          </div>
          <div className="min-w-0">
            <CodeTabs
              tabs={[
                { id: "cli", label: "Terminal", code: cliCode },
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
              This is a developer preview at version 0.3. Here is what you can rely on today.
            </p>
          </div>
          <dl className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {status.map(([label, text]) => (
              <div key={label} className="grid gap-1 p-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
                <dt className="text-sm font-medium text-[var(--fg)]">{label}</dt>
                <dd className="text-sm leading-6 text-[var(--muted)]">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="passport-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="passport-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              Every app gets a passport
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-[var(--muted)]">
              The passport is the app&rsquo;s record. It names the repo, the owner and the kind of
              data the app holds, lists every run in order, and says where the app stands at the
              latest commit. Old runs are never rewritten when the app is tested again.
            </p>
            <p className="mt-4 text-[15px] leading-7 text-[var(--muted)]">
              Locally it&rsquo;s <code className="font-mono text-[14px]">validationroom passport</code>.
              When CI publishes a signed receipt, the passport gets a public page and a README badge,
              so a client, a reviewer or your IT team can check it without asking you.
            </p>
            <p className="mt-4 text-sm">
              <Link href="/p/example/expenses" className="underline underline-offset-4 hover:no-underline">
                See an example passport
              </Link>
            </p>
          </div>
          <div className="vr-card p-5 sm:p-6">
            <p className="text-xs text-[var(--subtle)]">Example · github.com/acme/expenses</p>
            <p className="mt-2 text-lg font-semibold">expenses-portal</p>
            <p className="mt-1 text-sm font-semibold text-[var(--not-reproduced)]">Passing</p>
            <ol className="mt-4 space-y-2 font-mono text-[13px] text-[var(--muted)]">
              <li>11th Dec · c41d9e0 · 0 failed, 5 held</li>
              <li>10th Dec · 9f2c1e7 · 1 failed, 4 held</li>
            </ol>
            <p className="mt-4 text-[13px] leading-6 text-[var(--muted)]">
              The first run found that one test user could read another&rsquo;s expenses. The next
              commit fixed it. Both runs stay on the record.
            </p>
            {/* The badge as a README would show it. */}
            <img className="mt-4" src="/p/example/expenses/badge.svg" alt="ValidationRoom: passing" />
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="decide-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <h2 id="decide-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            Evidence, then your decision
          </h2>
          <div className="max-w-[46rem] space-y-4 text-[17px] leading-7 text-[var(--muted)]">
            <p>
              A receipt only records what happened. Whether that&rsquo;s good enough is up to you,
              set in the contract&rsquo;s <code className="font-mono text-[15px]">policy:</code>.
              A proven failure always fails; you can also fail a run when a rule couldn&rsquo;t be
              tested, or when too few tables have rules. Make the GitHub Action a required check
              and nothing merges that doesn&rsquo;t meet it.
            </p>
            <p>
              Every result carries the same statement of what it shows and what it doesn&rsquo;t,
              tied to a versioned method. A passing run means the rules held for that commit. It
              doesn&rsquo;t mean the app has no other problems, and it says nothing about the live
              site.
            </p>
          </div>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="receipt-heading">
        <div className="vr-container">
          <div className="max-w-[46rem]">
            <h2 id="receipt-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              What a receipt records
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-[var(--muted)]">
              One rule per row, with the outcome a probe supports. The models and plugins are named
              so a reader can see how the run was put together.
            </p>
          </div>
          <div className="mt-8">
            <ReceiptView receipt={sampleReceipt} ruleText={sampleRuleText} example />
          </div>
          <p className="mt-4 text-sm">
            <Link
              href={`/r/${sampleReceiptId}`}
              className="underline underline-offset-4 hover:no-underline"
            >
              Open the receipt page
            </Link>
          </p>
        </div>
      </section>

      <section className="vr-section" aria-labelledby="plugin-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="plugin-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              Write your own check
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-[var(--muted)]">
              A plugin plans probes, runs them with scoped persona clients, and judges the
              observations it gets back. It never receives a service key, and it cannot set an
              outcome from model output.
            </p>
            <p className="mt-4 text-sm">
              <Link
                href="/docs#write-a-plugin"
                className="underline underline-offset-4 hover:no-underline"
              >
                Read the plugin guide
              </Link>
            </p>
          </div>
          <pre className="vr-code" tabIndex={0}>
            <code>{pluginCode}</code>
          </pre>
        </div>
      </section>
    </>
  );
}
