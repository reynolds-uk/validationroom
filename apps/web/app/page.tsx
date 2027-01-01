import Link from "next/link";
import type { Metadata } from "next";

import { CaughtExample } from "@/components/caught-example";
import { CodeBlock } from "@/components/code-block";
import { JsonLd } from "@/components/json-ld";
import { SetupOutput } from "@/components/setup-output";
import { StrangerView } from "@/components/stranger-view";
import { FAQS, GITHUB_URL, NPM_URL, SITE_TITLE, SITE_URL, SUMMARY, VERSION } from "@/lib/site";
import { curly } from "@/lib/typography";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description:
    "AI coding tools can take out a sign-in check while changing something else, and the app still looks right to you. ValidationRoom asks your running app for its data as a stranger would, and tells your coding agent what to close. Free and open source. It runs on your machine.",
  alternates: { canonical: "/" },
};

// The homepage has room for a few questions. The full list is at /docs/questions and in /llms.txt.
const HOME_QUESTIONS = [
  "Do I need it?",
  "Does this really happen?",
  "How is it different from the tests my coding agent writes?",
  "Which coding agents does it work with?",
  "Does it touch my live site or real data?",
  "What doesn't it check?",
];
const HOME_FAQS = HOME_QUESTIONS.flatMap((question) => {
  const faq = FAQS.find((item) => item.question === question);
  return faq === undefined ? [] : [{ question, answer: faq.short ?? faq.answer }];
});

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
    author: { "@type": "Person", name: "David Reynolds", url: "https://github.com/reynolds-uk" },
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

      <section className="vr-container vr-first">
        <div>
          <h1 className="vr-title">Find out when your AI leaves your data open to strangers</h1>
          <p className="mt-6 text-[1.1875rem] leading-8 text-[var(--muted)]">
            AI coding tools can take out a sign-in check while they change something else. You
            won&rsquo;t notice, because you&rsquo;re signed in. ValidationRoom asks your app the way a
            stranger would, each time your AI changes it, and tells your coding agent what to close.
          </p>
          <div className="mt-8 max-w-[28rem]">
            <CodeBlock code="npx validationroom setup" label="the command that sets it up" prompt />
          </div>
          <p className="mt-4 text-[var(--muted)]">
            Run it in your app&rsquo;s folder. It&rsquo;s free and open source, runs on your own
            machine, and needs Node 22 or later but no account or AI key.
          </p>
          <p className="mt-3 text-[var(--muted)]">
            To see it work first: <code className="whitespace-nowrap">npx validationroom demo</code>
          </p>
        </div>
        <StrangerView />
      </section>

      <section className="vr-container" aria-label="An example">
        <CaughtExample />
      </section>

      <section id="start" className="vr-container scroll-mt-8" aria-labelledby="start-heading">
        <div className="vr-row">
          <div className="vr-side">
            <h2 id="start-heading">Set it up once, and it keeps checking</h2>
            <p>
              Run <code>npx validationroom setup</code> in your app&rsquo;s folder. It shows what a
              stranger can get now, and you tick what is meant to be open.
            </p>
            <p>
              Then it asks which coding agent you use and turns the check on there, so you don&rsquo;t
              have to remember. In Claude Code, Cursor and Codex it runs by itself after a change that
              matters. <Link href="/docs/agents">Other agents</Link> are told to run it.
            </p>
            <p>
              <Link href="/docs/github-actions">Pull requests</Link> can be checked too.
            </p>
            <p>
              <Link href="/docs">Read the quick start</Link>.
            </p>
          </div>
          <SetupOutput />
        </div>
      </section>

      <section id="faq" className="vr-container scroll-mt-8" aria-labelledby="faq-heading">
        <div className="vr-row">
          <div className="vr-side">
            <h2 id="faq-heading">Questions</h2>
            <p>
              <Link href="/docs/questions">More questions</Link>
            </p>
          </div>
          <dl className="vr-questions">
            {HOME_FAQS.map((faq) => (
              <div key={faq.question}>
                <dt>{curly(faq.question)}</dt>
                <dd>{curly(faq.answer)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
