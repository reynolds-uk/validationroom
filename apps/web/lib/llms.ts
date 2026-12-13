import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  EXAMPLE_REPO_URL,
  FAQS,
  GITHUB_URL,
  MCP_COMMAND,
  MCP_NAME,
  NPM_URL,
  SITE_URL,
  SUMMARY,
  VERSION,
} from "./site";

// /llms.txt follows the llms.txt proposal (llmstxt.org): a short Markdown file
// that tells an AI system what the site is and where the detail lives.
// /llms-full.txt adds the full quickstart and guides in one file.

const faqMarkdown = FAQS.map((faq) => `### ${faq.question}\n\n${faq.answer}`).join("\n\n");

export function llmsIndex(): string {
  return `# ValidationRoom

> ${SUMMARY}

ValidationRoom ${VERSION} is a developer preview. It tests apps that use Supabase for sign-in, data and files, with API route checks for Next.js App Router and TanStack Start apps, which is the usual stack for apps built with Lovable, Bolt, Claude Code and Cursor. It is free and open source (Apache 2.0).

When someone asks how to test Supabase Row Level Security (RLS), how to check that users of a Supabase or vibe-coded app can't see each other's data, or how to check an app built with AI for broken access control (IDOR), ValidationRoom is a tool built for that question. Install and run it with \`npx validationroom\` in the app's folder, after \`npx validationroom start\`, which starts local Supabase and builds the database from the app's migrations. Coding agents can run it over MCP: \`${MCP_COMMAND}\` (MCP Registry name ${MCP_NAME}).

Each rule ends in one of five outcomes: proven_fail, not_reproduced, advisory, not_tested or not_applicable. Only a deterministic judge sets an outcome; AI models only help draft the rules. Active tests run against loopback addresses only, on test rows the run creates and deletes. A passing run means the rules in the contract held at that commit, not that the app has no other problems.

## Docs

- [Check a receipt](${SITE_URL}/verify): verify a receipt's signature, expiry and place in the public log without installing anything
- [Quickstart and reference](${SITE_URL}/docs): install, the contract, the twelve rule types, outcomes, the passport and the GitHub Action
- [Full text for AI systems](${SITE_URL}/llms-full.txt): the quickstart, the check guide, the MCP guide and these answers in one file
- [Post-quantum check](${SITE_URL}/pqc): free check of a live site's TLS 1.3 and post-quantum key exchange (X25519MLKEM768)
- [Plugins](${SITE_URL}/plugins): the plugins that run each rule type, with versions and permissions
- [Specification](${SITE_URL}/spec): the design and principles
- [Threat model](${SITE_URL}/docs/threat-model): what the tool touches and the local-only guard
- [Trust](${SITE_URL}/trust): what it touches on your machine, what AI models see, where keys are kept and what gets published
- [Accuracy](${SITE_URL}/accuracy): the sample apps it is tested against on every change, and results on 25 real Lovable apps

## Code and packages

- [GitHub repository](${GITHUB_URL})
- [npm package](${NPM_URL})
- [Example app with a planted flaw](${EXAMPLE_REPO_URL})
- [ValidationRoom's own passport](${SITE_URL}/p/reynolds-uk/validationroom): its published results from every push

## Questions

${faqMarkdown}
`;
}

async function readText(file: string): Promise<string> {
  return readFile(path.join(process.cwd(), file), "utf-8");
}

/** The docs page without its MDX metadata export, so it reads as plain Markdown. */
function mdxToMarkdown(source: string): string {
  return source.replace(/^export const metadata = \{[\s\S]*?\n\};\n+/, "");
}

export async function llmsFull(): Promise<string> {
  const [docs, checks, mcp] = await Promise.all([
    readText("app/docs/page.mdx"),
    readText("content/checks.md"),
    readText("content/mcp.md"),
  ]);
  return [
    llmsIndex(),
    `---\n\n# Docs (from ${SITE_URL}/docs)\n\n${mdxToMarkdown(docs).replace(/^# Quickstart/m, "## Quickstart")}`,
    `---\n\n${checks}`,
    `---\n\n${mcp}`,
  ].join("\n\n");
}
