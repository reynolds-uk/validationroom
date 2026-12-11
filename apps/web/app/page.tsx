import Link from "next/link";
import type { Metadata } from "next";

import { CodeTabs } from "@/components/code-tabs";
import { ReceiptView } from "@/components/receipt-view";
import { sampleReceipt, sampleReceiptId, sampleRuleText } from "@/lib/sample-receipt";

export const metadata: Metadata = {
  title: { absolute: "ValidationRoom" },
  description:
    "ValidationRoom creates test users, tries to read and change each other's data, and records what happened in a signed receipt. Open source.",
};

// Developer preview: not on npm yet, so show commands that work today.
const cliCode = `git clone https://github.com/reynolds-uk/validationroom
cd validationroom && pnpm install && pnpm build
supabase start
node packages/cli/dist/cli.js init --app-dir ../your-app
node packages/cli/dist/cli.js verify --contract validationroom.yaml --app-dir ../your-app`;

const claudeCode = `claude mcp add validationroom -- node /path/to/validationroom/packages/cli/dist/cli.js mcp`;

const actionCode = `- uses: reynolds-uk/validationroom/action@v0
  with:
    publish: \${{ github.ref == 'refs/heads/main' }}`;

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
    label: "signed receipt",
    text: "Outcomes and evidence, bound to that commit and expiring after 30 days.",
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
              Your AI built the app. Check that users only see their own data.
            </h1>
            <p className="mt-5 max-w-[34rem] text-[17px] leading-7 text-[var(--muted)]">
              ValidationRoom creates test users, tries to read and change each other&rsquo;s data,
              and records what happened in a signed receipt. It tests what requests actually
              return, not what the code looks like.
            </p>
            <p className="mt-4 text-sm text-[var(--subtle)]">
              Next.js and Supabase apps · runs on your machine or in CI, never against a live site
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/docs" className="vr-btn vr-btn-primary">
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
            <CodeTabs
              tabs={[
                { id: "cli", label: "CLI", code: cliCode },
                { id: "claude", label: "Claude Code", code: claudeCode },
                { id: "action", label: "GitHub Action", code: actionCode },
              ]}
            />
          </div>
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
