import Link from "next/link";
import type { Metadata } from "next";

import { CodeTabs } from "@/components/code-tabs";
import { JsonLd } from "@/components/json-ld";
import { TerminalDemo } from "@/components/terminal-demo";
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
    "See who can reach what in your app, and what opened up each time your AI changes it. One command asks your running app as a stranger and shows what answers. Free and open source, for web apps built with Claude Code, Lovable, Cursor and similar tools. It runs on your machine and needs no account and no AI key.",
  alternates: { canonical: "/" },
};

const terminalCode = `cd your-app
npx validationroom map`;

const claudeCode = `claude plugin marketplace add reynolds-uk/validationroom
claude plugin install validationroom@validationroom

# then, in Claude Code with your app running:
/validationroom:map`;

const actionCode = `- uses: reynolds-uk/validationroom/action@v0
  with:
    install-command: npm ci
    app-start-command: npm run dev`;

const checkGroups = [
  {
    title: "What a stranger can reach",
    scope: "Any app · the map, one command",
    items: [
      "Every route and page it finds, asked without signing in.",
      "Whether a secret key is in your code or in a script the browser downloads.",
      "On a Supabase app, whether a table gives a test user's rows to a visitor or to another user.",
    ],
  },
  {
    title: "What one user can do to another",
    scope: "Apps with sign-in · rules you agree to",
    items: [
      "Reading, changing or deleting a record someone else made.",
      "On a Supabase app, other people's rows and files, and changing their own role, plan or credits.",
      "Things that take several steps, such as booking one slot twice.",
    ],
  },
  {
    title: "What answers when it shouldn't",
    scope: "Any app · rules you agree to",
    items: [
      "Routes that change something and don't ask who is calling.",
      "Webhooks that accept a request with no signature.",
      "Debug and test routes left open, and pages that show private text to a visitor.",
    ],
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
    title: "See it",
    command: "npx validationroom map",
    text: "It asks your running app for every route and page it can find, as a stranger would, and shows what answered. You tick what is meant to be open. The rest needs closing, and it gives you the words to paste to your AI.",
  },
  {
    title: "Keep it",
    command: "/validationroom:map in Claude Code",
    text: "Your answers are saved in a small file beside your code. When a change opens something that was closed, Claude is told the exact request before it finishes, and a pull request says so at the top.",
  },
  {
    title: "Test further",
    command: "npx validationroom",
    text: "Agree to rules such as “only the person who wrote a note can read it”. Two test users then sign in and try to break each one. Real requests decide every result. An AI model never does.",
  },
];

const status = [
  [
    "Works now",
    "Any web app that runs on your machine: its routes, pages, secret keys and webhooks. Supabase apps get their tables, views and files tested too. Apps with their own sign-in can be tested with two signed-in users, by cookie or token, and we test that against Better Auth on every change. It runs in the terminal, in Claude Code, in GitHub Actions and through MCP.",
  ],
  [
    "Not yet",
    "It can't solve a captcha or sign in through another company, so for those apps you give it two test sessions. It doesn't test your live site, Next.js server actions or Supabase edge functions, and it doesn't look for other kinds of fault, such as code injection or out-of-date packages.",
  ],
] as const;

// The homepage shows the questions most people ask first. The full list is in /llms.txt.
const HOME_QUESTIONS = new Set([
  "Who is it for?",
  "Does it touch my live site or real data?",
  "Can it check my app while Claude Code works on it?",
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
      "access map, Claude Code plugin, Supabase, Row Level Security, RLS testing, Next.js, Express, Node.js, access control, IDOR, broken access control, Lovable, Claude Code, Cursor, MCP, vibe coding",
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

      <section className="vr-hero-texture overflow-hidden border-b border-[var(--border)]">
        <div className="vr-container grid gap-10 py-16 sm:py-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div className="min-w-0">
            <p className="vr-eyebrow">Free and open source · For apps built with AI</p>
            <h1 className="vr-heading mt-4 text-[clamp(2.2rem,5vw,3.6rem)] font-semibold leading-[1.07]">
              See who can reach what in your app, each time your AI changes it.
            </h1>
            <p className="mt-5 max-w-[34rem] text-[17px] leading-7 text-[var(--muted)]">
              ValidationRoom asks your running app the way a stranger would and shows you what
              answers. You say what is meant to be open. After that, when a change opens something
              else, you and your coding agent find out before it ships.
            </p>
            <p className="mt-4 max-w-[34rem] text-[15px] leading-6 text-[var(--muted)]">
              It runs on your own machine and never contacts your live site. No account and no AI
              key.
            </p>
            <div className="mt-6 max-w-[34rem] overflow-x-auto rounded-md border border-[var(--border-strong)] bg-[var(--code-bg)] px-4 py-3 font-mono text-[14px]">
              <span className="text-[var(--not-reproduced)]">$ </span>npx validationroom map
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="#start" className="vr-btn vr-btn-primary">
                Ways to start
              </Link>
              <Link href="/docs" className="vr-btn vr-btn-outline">
                Docs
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

      <section id="how" className="vr-section scroll-mt-20" aria-labelledby="how-heading">
        <div className="vr-container">
          <h2 id="how-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            How it works
          </h2>
          <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] lg:grid-cols-3">
            {steps.map((step) => (
              <li key={step.command} className="bg-[var(--bg)] p-6">
                <h3 className="font-semibold">{step.title}</h3>
                <p className="mt-3 text-[15px] leading-6 text-[var(--muted)]">{step.text}</p>
                <p className="mt-4 font-mono text-xs text-[var(--subtle)]">{step.command}</p>
              </li>
            ))}
          </ol>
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
            Another {REAL_APPS.notTested} rules couldn&rsquo;t be tested. The rules were drafted
            from each app&rsquo;s schema, and each failure is for the app&rsquo;s owner to judge. We
            name no app.{" "}
            <Link href="/accuracy" className={linkClass}>
              See how the numbers were counted
            </Link>
            .
          </p>
        </div>
      </section>

      <section id="start" className="vr-section scroll-mt-20" aria-labelledby="start-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="start-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
              Ways to start
            </h2>
            <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
              Start in the terminal to see where your app stands. Add the Claude Code plugin to be
              told as things change, and the GitHub Action to be told on each pull request.
            </p>
            <p className="mt-4 text-[15px] leading-7 text-[var(--muted)]">
              You need Node 22 or later and an app that runs on your machine. To cover a Supabase
              app&rsquo;s tables you also need Docker and the Supabase CLI, and{" "}
              <code className="font-mono text-[14px]">npx validationroom start</code> makes the
              local copy.
            </p>
            <p className="mt-4 text-sm">
              <Link href="/docs" className={linkClass}>
                Quick start
              </Link>
              {" · "}
              <Link href="/docs/claude-code" className={linkClass}>
                Inside Claude Code
              </Link>
              {" · "}
              <Link href="/docs/agents" className={linkClass}>
                Cursor and others
              </Link>
              {" · "}
              <Link href="/docs/github-actions" className={linkClass}>
                In GitHub Actions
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

      <section className="vr-section" aria-labelledby="checks-heading">
        <div className="vr-container">
          <h2 id="checks-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            What it checks
          </h2>
          <p className="mt-3 max-w-[42rem] text-[17px] leading-7 text-[var(--muted)]">
            The map covers the first column. You agree to the rules in the other two, and can write
            your own.{" "}
            <Link href="/docs/contract" className={linkClass}>
              Every rule type
            </Link>
            {" · "}
            <Link href="/docs/compare" className={linkClass}>
              Beside other tools
            </Link>
          </p>
          <div className="mt-8 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] md:grid-cols-3">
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
              </div>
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
              A developer preview, version {SHORT_VERSION}. Sample apps with planted flaws check
              on every commit that it finds what it should and nothing more. We also run it on
              this site, and{" "}
              <Link href="/p/reynolds-uk/validationroom" className={linkClass}>
                publish every result
              </Link>
              .
            </p>
            <p className="mt-3 text-sm">
              <a href={`${GITHUB_URL}/blob/main/CHANGELOG.md`} rel="noreferrer noopener" className={linkClass}>
                What changed in each version
              </a>
              {" · "}
              <a href={`${GITHUB_URL}/blob/main/ROADMAP.md`} rel="noreferrer noopener" className={linkClass}>
                What is next
              </a>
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

      <section id="faq" className="vr-section scroll-mt-20" aria-labelledby="faq-heading">
        <div className="vr-container grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <h2 id="faq-heading" className="vr-heading text-2xl font-semibold sm:text-3xl">
            Questions
          </h2>
          <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {HOME_FAQS.map((faq) => (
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
    </>
  );
}
